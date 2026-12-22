"""Training-only contrasts at the first decision after each simulated action."""

import hashlib
import json
from pathlib import Path

import numpy as np
import observation

from entity_encoder import ROLES
from samples import TRAIN

RESOURCE = "resource"
OBJECT = "object"
BOTH = "both"
MODES = (RESOURCE, OBJECT, BOTH)
WEIGHT = .25


def compress(x):
    if not np.isfinite(x).all():
        raise ValueError("Non-finite consequence target")
    return np.sign(x) * np.log1p(np.abs(x))


def object_table(results, tokens, width, extra_tokens=()):
    # Keep the union, including unchanged counterparts for the other actions.
    # This mask is only used for the loss, never by the decision network.
    changed = {}
    for action, result in enumerate(results):
        seen = set()
        for index, *values in result["changes"]:
            if type(index) is not int or not 0 <= index < tokens or index in seen or len(values) != width:
                raise ValueError("Invalid object transition")
            seen.add(index)
            if index not in changed:
                changed[index] = np.zeros((len(results), width), np.float32)
            changed[index][action] = values
    for index in extra_tokens:
        if index not in changed:
            changed[index] = np.zeros((len(results), width), np.float32)
    if not changed:
        return None
    return np.array(list(changed)), compress(np.stack(list(changed.values()), axis=1))


class Forecast:
    def __init__(self, folder, dataset, table, mode, transitions, token_counts, action_width, entity_width, seed):
        meta = json.loads((folder / "manifest.json").read_text(encoding="utf-8"))
        if (mode not in MODES or Path(meta["dataset"]).resolve() != dataset.resolve()
                or Path(meta["entityFolder"]).resolve() != table.resolve()):
            raise ValueError("Consequence dataset or task mismatch")
        self.transitions = transitions
        self.resources = None
        self.objects = None
        self.states = None
        self.state_width = 0
        self.params = []
        shape = transitions.offsets.shape
        self.object_width = len(meta["objectColumns"])
        if mode in (RESOURCE, BOTH):
            width = len(meta["resourceColumns"])
            self.resources = np.zeros((*shape, width), np.float32)
            self.params.append(np.zeros((action_width, width), np.float32))
        if mode in (OBJECT, BOTH):
            self.objects = [None] * shape[0]
            if "observation" in meta:
                if meta["observation"] != json.loads((table / "manifest.json").read_text(encoding="utf-8")).get("observation"):
                    raise ValueError("Observation and outcome schemas disagree")
                self.state_width = observation.columns(meta["observation"])
                self.states = [None] * shape[0]
                self.params.append(np.zeros((self.state_width, action_width), np.float32))
            rng = np.random.default_rng(seed + 3)
            for size in (action_width, entity_width, ROLES):
                self.params.append(rng.normal(0, size ** -.5, (size, action_width)).astype(np.float32))
            self.params.append(np.zeros((action_width, self.object_width), np.float32))
        self.weight = WEIGHT / ((2 if mode == BOTH else 1) + int(self.states is not None))
        path = folder / (TRAIN + ".jsonl")
        self.load(dataset, token_counts, path)
        with path.open("rb") as data:
            self.info = dict(mode=mode, weightPerTask=self.weight, sha256=hashlib.file_digest(data, "sha256").hexdigest(),
                             labels=int(transitions.counts.sum()), resourceColumns=meta["resourceColumns"],
                             objectColumns=meta["objectColumns"], stateColumns=self.state_width)

    def load(self, dataset, token_counts, path):
        i = 0
        with (dataset / (TRAIN + ".jsonl")).open() as labels, path.open() as file:
            for line, record in zip(labels, file, strict=True):
                game, outcomes = json.loads(line), json.loads(record)
                if game["hash"] != outcomes["hash"]:
                    raise ValueError("Consequence game mismatch")
                steps = outcomes["steps"]
                for _, _, _, step, *_ in game["labels"]:
                    n = self.transitions.counts[i]
                    if n:
                        row = steps.pop(str(step))
                        results = row["results"]
                        if len(results) != n or row["indices"] != self.transitions.offsets[i, :n].tolist():
                            raise ValueError("Consequence candidate mismatch")
                        if self.resources is not None:
                            values = np.asarray([r["resources"] for r in results], np.float32)
                            if values.shape != self.resources[i, :n].shape:
                                raise ValueError("Invalid resource transition")
                            self.resources[i, :n] = compress(values)
                        if self.objects is not None:
                            size = token_counts[i]
                            changed = set()
                            if self.states is not None:
                                rows = []
                                for j, result in enumerate(results):
                                    values = observation.unpack(result["state"], size, self.state_width)
                                    changed.update(values[:, 0].astype(int))
                                    rows.append(np.column_stack((np.full(len(values), j, np.float32), values)))
                                self.states[i] = np.concatenate(rows)
                            self.objects[i] = object_table(results, size, self.object_width, sorted(changed))
                    i += 1
                if steps:
                    raise ValueError("Unmatched consequence step")
        if i != len(token_counts):
            raise ValueError("Incomplete consequence data")

    def loss(self, z, h, refs, params, ids, weights, tensor, select=None):
        import torch
        counts = self.transitions.counts[ids]
        offsets = self.transitions.offsets[ids]
        active = np.arange(offsets.shape[1]) < counts[:, None]
        selector = np.zeros((*active.shape, z.shape[1]), np.float32)
        selector[*np.nonzero(active), offsets[active]] = 1
        moves = tensor(selector) @ z
        factors = (active / np.maximum(1, counts[:, None])).astype(np.float32)

        def contrast(prediction, targets, scales):
            delta = (prediction - tensor(targets)).flatten(start_dim=2)
            delta = delta - (delta * tensor(factors[:, :, None])).sum(dim=1, keepdim=True)
            return (delta.square() * tensor(scales)).sum()

        scale = factors * weights[:, None]
        loss = 0
        if self.resources is not None:
            loss = contrast(moves @ params[0], self.resources[ids], scale[:, :, None] / self.resources.shape[-1])
        if self.objects is not None:
            indices, roles, targets, scales = self.pack_objects(ids, refs, offsets, scale)
            action, entity, role, output = params[-4:]
            objects = tensor(indices) @ h
            joint = (moves @ action).unsqueeze(2) + (objects @ entity).unsqueeze(1) + tensor(roles) @ role
            hidden = torch.relu(joint)
            loss = loss + contrast(hidden @ output, targets, scales)
            if self.states is not None:
                fields, labels, factors_by_field = self.pack_states(ids, scale, hidden.shape[2])
                if len(fields):
                    decoder = select(params[-5], fields) if select else params[-5][fields]
                    loss = loss + contrast(hidden @ decoder.T, labels, factors_by_field)
                elif not select:
                    loss = loss + params[-5].sum() * 0
        return self.weight * .5 * loss

    def pack_states(self, ids, scale, size):
        # Compare the same token/field under every move, including alternatives
        # that left it unchanged. No outcome-dependent mask enters policy scoring.
        rows = [self.states[i] for i in ids]
        present = [r[:, 2] for r in rows if r is not None and len(r)]
        if not present:
            return [], None, None
        fields = np.unique(np.concatenate(present)).astype(int)
        targets = np.zeros((*scale.shape, size, len(fields)), np.float32)
        weights = np.zeros_like(targets)
        for i, row in enumerate(rows):
            if row is None or not len(row):
                continue
            moves, tokens, keys = row[:, :3].astype(int).T
            locations = {t: j for j, t in enumerate(self.objects[ids[i]][0])}
            local = [locations[t] for t in tokens]
            names = np.searchsorted(fields, keys)
            targets[i, moves, local, names] = row[:, 3]
            mask = np.any(targets[i] != 0, axis=0)
            weights[i] = scale[i, :, None, None] * mask / mask.sum()
        return fields, targets, weights.reshape(*scale.shape, -1)

    def pack_objects(self, ids, refs, offsets, scale):
        rows = [self.objects[i] for i in ids]
        size = max(1, max(len(row[0]) if row else 0 for row in rows))
        indices = np.zeros((len(ids), size, refs.shape[2]), np.float32)
        roles = np.zeros((*offsets.shape, size, ROLES), np.float32)
        targets = np.zeros((*offsets.shape, size, self.object_width), np.float32)
        scales = np.zeros(targets.shape, np.float32)
        for i, row in enumerate(rows):
            if row is None:
                continue
            tokens, labels = row
            n, count, width = labels.shape
            indices[i, np.arange(count), tokens] = 1
            local = refs[i].reshape(-1, ROLES, refs.shape[2])[offsets[i, :n]]
            roles[i, :n, :count] = local.transpose(0, 2, 1)[:, tokens]
            targets[i, :n, :count] = labels
            scales[i, :n, :count] = scale[i, :n, None, None] / (count * width)
        return indices, roles, targets, scales.reshape(*offsets.shape, -1)
