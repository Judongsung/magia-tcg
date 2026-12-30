"""Train the existing E12 network without reading any historical weights or logits."""
import base64
import os

import numpy as np
import torch
from torch import nn
from torch.nn import functional as F

import directml_policy as ops
import entity_encoder
import immediate_loss
import observation
from fullGames.dataset import decode
from fullGames.objective import EpisodeHead
from network import ModelSpec, initialize
from pooling import MEAN, add_context, context_export
from samples import CLIP
from train import export_model

from .storage import MIB, digest, guard, save, sync_folder

WIDTH = 64
SEED = 62031
OUTCOME_WEIGHT = .25
PREFERENCE_WEIGHT = .25
PLAYER_WEIGHT = .05
WEIGHT_DECAY = .01
MAX_NORM = 1.
MIN_NORM = 1e-3
LAYERS = ModelSpec("e36", (WIDTH, WIDTH // 2), .001)


# Bound padding cost even when a few turns have many virtual card references.
ATTENTION_BUDGET = 16 * 96**2
REFERENCE_BUDGET = 16 * 96 * 48


def partitions(rows, micro):
    batch = []
    tokens = moves = 0
    for row in rows:
        size = len(row["packet"]["tokens"])
        slots, count = max(tokens, size), max(moves, row["count"])
        n = len(batch)+1
        if batch and (n > micro or n * slots**2 > ATTENTION_BUDGET or n * slots * count > REFERENCE_BUDGET):
            yield batch
            batch, tokens, moves = [], 0, 0
        tokens, moves = max(tokens, size), max(moves, row["count"])
        batch.append(row)
    if batch:
        yield batch


def parameters(values):
    return nn.ParameterList([nn.Parameter(torch.from_numpy(v.copy())) for v in values])


class Policy(nn.Module):
    def __init__(self, root, schema, plan):
        super().__init__()
        self.schema = schema
        self.mean = np.asarray(plan["mean"], dtype=np.float32)
        self.inverse = np.asarray(plan["inverse"], dtype=np.float32)
        self.stats = plan["results"]
        folder = root / "schema"
        # Use the project's own initialization and JSON exporter. Do not read a
        # train.jsonl table into the encoder or load any prior observation weights.
        definitions = folder / "definitions.json"
        save(definitions, schema["definitions"])
        save(folder / "manifest.json", dict(columns=schema["columns"], edgeTypes=schema["edgeTypes"],
             definitions=definitions.name, definitionHash=digest(definitions),
             observation=dict(version=schema["stateVersion"], columns=plan["vocabulary"])))
        self.objects = entity_encoder.Encoder(folder, None, WIDTH, SEED, entity_encoder.ATTENTION, None,
                                              width=WIDTH, e12=True)
        model = initialize(len(self.mean), LAYERS, np.random.default_rng(SEED))
        add_context(model, MEAN, SEED + 1)
        self.policy = parameters(model)
        self.encoder = parameters(self.objects.params)
        self.predictions = EpisodeHead(self.stats, MIN_NORM)
        self.rules = torch.from_numpy(self.objects.definitions.matrix)
        self.parts = torch.from_numpy(self.objects.definitions.parts)

    def optimizer(self):
        matrices, other = [], []
        for p in self.parameters():
            (matrices if p.ndim == 2 else other).append(p)
        return torch.optim.AdamW([dict(params=matrices, weight_decay=WEIGHT_DECAY),
                                  dict(params=other, weight_decay=0.)], lr=LAYERS.rate, foreach=False)

    def definition_table(self):
        return self.rules @ torch.tanh(self.parts @ self.encoder[-1])

    def unpack(self, rows):
        enc = self.objects
        items = list(entity_encoder.iter_rows((r["packet"] for r in rows), enc.columns, enc.types,
                                               enc.definitions, enc.state_width))
        counts = np.array([r["count"] for r in rows])
        if (counts < 2).any() or any(item[2] != n for item, n in zip(items, counts, strict=True)):
            raise ValueError("Invalid number of legal moves")
        raw = b"".join(base64.b64decode(r["packet"]["rows"], validate=True) for r in rows)
        x = np.frombuffer(raw, np.int8).reshape(int(counts.sum()), len(self.mean))
        x = np.clip((x-self.mean)*self.inverse, -CLIP, CLIP)
        starts = np.cumsum(counts)-counts
        indices = np.arange(len(rows))
        # Targets stay out of the input. Use the same token, zone, relation
        # and candidate packing math as the DirectML trainer, on the CPU.
        packed = ops.pack(items, enc.shared, len(enc.types), x, starts, starts, np.zeros(len(rows)), indices)
        slots = packed[0].shape[1]
        ids = np.zeros((len(rows), slots), np.int64)
        for i, item in enumerate(items):
            ids[i, :len(item[4])] = item[4]
        state, keys = observation.pack(items, slots)
        extra = (torch.from_numpy(state) @ self.encoder[-2][torch.from_numpy(keys)]).reshape(len(rows), slots, -1)
        return ops.upload(packed, "cpu"), ids, extra

    def forward(self, rows, lookup):
        tensors, ids, extra = self.unpack(rows)
        logits, latent, _, _, _ = ops.policy_outputs(
            tensors, self.policy, self.encoder[:self.objects.base_count],
            self.objects.heads, self.objects.shared, lookup[ids]+extra)
        return logits, latent, tensors[-2]

    def losses(self, rows, lookup):
        logits, latent, mask = self(rows, lookup)
        losses = {}
        # A single microbatch may contain rehearsal, ranked pairs and player
        # actions. Each stream has its own weight over the whole training pass.
        labels = np.array([r.get("selected", 0) for r in rows])
        if any(not 0 <= i < r["count"] for i, r in zip(labels, rows, strict=True)):
            raise ValueError("Invalid teacher choice")
        supervision = np.array([r.get("policy", 0.) for r in rows])
        if supervision.any():
            targets = np.zeros(logits.shape)
            targets[np.arange(len(rows)), labels] = supervision
            danger = {}
            for j, r in enumerate(rows):
                if "danger" in r:
                    case = r["danger"]
                    bad, safe = case["defeated"], case["alternatives"]
                    if not bad or not safe or min(bad+safe) < 0 or max(bad+safe) >= r["count"] or set(bad) & set(safe):
                        raise ValueError("Invalid immediate defeat evidence")
                    danger[j] = bad, safe, labels[j] in bad
            comparison = immediate_loss.pack(danger, range(len(rows)), targets, ops.MASK)
            logp = F.log_softmax(logits + mask, dim=1)
            losses["imitate"] = -(logp * torch.from_numpy(targets)).sum()
            if comparison:
                losses["avoid"] = immediate_loss.penalty(logits, tuple(torch.from_numpy(x) for x in comparison))

        ix = [j for j, r in enumerate(rows) if r.get("rank", 0.)]
        if ix:
            good, bad = zip(*(rows[j]["preferred"] for j in ix))
            if any(min(a, b) < 0 or max(a, b) >= rows[j]["count"] or a == b
                   for j, a, b in zip(ix, good, bad, strict=True)):
                raise ValueError("Invalid comparison endpoints")
            w = torch.tensor([rows[j]["rank"] for j in ix])
            losses["rank"] = PREFERENCE_WEIGHT * (F.softplus(logits[ix, bad]-logits[ix, good]) * w).sum()

        ix = [j for j, r in enumerate(rows) if r.get("future", 0.)]
        if ix:
            targets = decode([rows[j] for j in ix], self.predictions.width)
            selected = latent[ix, labels[ix]].double()
            weights = torch.tensor([rows[j]["future"] for j in ix], dtype=torch.float64)
            losses["future"] = OUTCOME_WEIGHT * self.predictions.objective(selected, targets, weights).mean()
        return losses

    def update(self, rows, optimizer, micro):
        optimizer.zero_grad(set_to_none=True)
        # Project the catalog once per effective batch. Propagate the sum of
        # microbatch gradients through the shared projection once, before clipping.
        table = self.definition_table()
        lookup = table.detach().requires_grad_()
        ordered = sorted(rows, key=lambda r: (len(r["packet"]["tokens"]), r["count"]))
        risky = [r for r in rows if "danger" in r and r.get("policy", 0.)]
        totals = dict(danger=len(risky), conflicts=sum(r["selected"] in r["danger"]["defeated"] for r in risky))
        for part in partitions(ordered, micro):
            terms = self.losses(part, lookup)
            if not terms:
                raise ValueError("No active objective")
            loss = sum(terms.values())
            if not torch.isfinite(loss):
                raise ArithmeticError("Non-finite cold-start loss")
            loss.backward()
            for k, v in terms.items():
                totals[k] = totals.get(k, 0.) + float(v.detach())
        table.backward(lookup.grad)
        norm = nn.utils.clip_grad_norm_(self.parameters(), MAX_NORM, error_if_nonfinite=True)
        if self.encoder[0].grad is None or self.encoder[ops.SECOND_BLOCK].grad is None:
            raise RuntimeError("The shared encoder is disconnected")
        optimizer.step()
        return dict(totals, norm=float(norm))

    def export(self, path):
        raw = [v.detach().numpy() for v in self.policy]
        self.objects.params = [v.detach().numpy().copy() for v in self.encoder]
        dense, context = context_export(raw, MEAN)
        context["entities"] = self.objects.export()
        schema = dict(featureVersion=self.schema["version"], columns=self.schema["actions"])
        temp = path.with_suffix(".part")
        guard(path.parent, 32 * MIB)
        try:
            checksum = export_model(temp, schema, (self.mean, self.inverse), dense, None, "linear", context)
            with temp.open("r+b") as f:
                os.fsync(f.fileno())
            os.replace(temp, path)
            sync_folder(path.parent)
            return checksum
        finally:
            temp.unlink(missing_ok=True)
