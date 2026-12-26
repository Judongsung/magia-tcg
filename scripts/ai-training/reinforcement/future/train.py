"""Probe a frozen E12 policy, then optionally tune its second block, pooling and scorer."""
from collections import Counter
from dataclasses import asdict
import json
from pathlib import Path

import numpy as np
import torch

from parity import FrozenPolicy, TOLERANCE, gpu, output_errors
from entity_encoder import export_e12
from network import Adam
from optimizer import checksum
from training.trainer import export
from value import CLIP_NORM, SEED
from value_data import TRAIN, VALIDATION
from .dataset import Dataset, MANIFEST, MODEL, labels
from .loss import initialize, metrics, objective, summarize

PROBE_RATE = .001
RATE = .00001
BATCH = 128
MICRO_BATCH = 16
REPORT = "report.json"


class Update:
    def __init__(self, params, rate):
        self.params = params
        self.values = [p.detach().cpu().numpy().copy() for p in params]
        self.optimizer = Adam(self.values, rate)
        for p in self.params:
            p.requires_grad_(True)

    @torch.no_grad()
    def step(self):
        grads = [p.grad.detach().cpu().numpy() for p in self.params]
        norm = np.sqrt(sum(float(np.square(g).sum()) for g in grads))
        if not np.isfinite(norm):
            raise FloatingPointError("Non-finite gradient")
        if norm > CLIP_NORM:
            grads = [g * (CLIP_NORM / norm) for g in grads]
        self.optimizer.update(self.values, grads)
        for p, value in zip(self.params, self.values, strict=True):
            p.copy_(torch.from_numpy(value).to(p.device))
            p.grad = None


def ordered(rows, micro):
    # Reduce padding without separating a factual move from its full set of alternatives.
    order = sorted(rows, key=lambda r: (len(r["entities"]["tokens"]) // 8, len(r["scores"])))
    for i in range(0, len(order), micro):
        yield order[i:i+micro]


def epoch(actor, params, data, args, weights, updates=(), rng=None, check=False):
    split = TRAIN if updates else VALIDATION
    totals = Counter()
    worst = 0.
    for rows in data.batches(split, args.batch, rng):
        mass = sum(r["mass"] for r in rows)
        pair_mass = sum(r["mass"] * sum(abs(p[2]) for p in r["pairs"]) / len(r["pairs"])
                        for r in rows if r["pairs"])
        for items in ordered(rows, args.micro_batch):
            inputs, offsets = actor.prepare(items)
            mask = inputs[-2]
            arrays = labels(items, data.schema, mask.shape[1], inputs[0].shape[1])
            targets = gpu.upload(arrays, actor.device)
            with torch.set_grad_enabled(bool(updates)):
                output = gpu.policy_outputs(inputs, actor.policy, actor.encoder, actor.heads, actor.shared, offsets)
                loss, errors, first = objective(output, mask, targets, params, data.temperature, weights, mass,
                                                max(pair_mass, 1.))
                if updates:
                    loss.backward()
            logits = output[0].detach().cpu().numpy()
            if check:
                worst = max(worst, float(np.max(output_errors(items, logits, data.temperature))))
                if worst >= TOLERANCE:
                    raise ValueError(f"Frozen policy differs from logged scores by {worst}")
            metrics(items, logits, first.cpu().numpy(), errors.cpu().numpy(), totals)
        for update in updates:
            update.step()
    if not totals["decisions"]:
        raise ValueError("Empty future prediction split")
    result = summarize(totals)
    if check:
        result["maxLogitOrLogProbabilityError"] = worst

    return result


def checkpoint(actor, model, path):
    # Preserve the trained vocabulary and the first object-attention block exactly.
    def arrays(tensors):
        return [x.detach().cpu().numpy() for x in tensors]

    export_e12(model["context"]["entities"], arrays(actor.encoder[gpu.SECOND_BLOCK:]))
    export(model, arrays(actor.policy), path)


def verify_export(actor, path, rows):
    # Re-open the exact exported JSON via the same loader used for frozen actors.
    loaded = FrozenPolicy(json.loads(path.read_bytes()), "cpu")
    before = actor.evaluate(rows)[0]
    after = loaded.evaluate(rows)[0]
    difference = float(np.max(np.abs(before - after)))
    if not difference < TOLERANCE:
        raise ValueError(f"Export changed logits by {difference}")

    return difference


def run(args, weights, device, adapter):
    data = Dataset(args.data)
    model = json.loads((args.data / MODEL).read_bytes())
    if "secondBlock" not in model["context"]["entities"]:
        raise ValueError("Expected a two-block E12 object policy")
    actor = FrozenPolicy(model, device)
    rng = np.random.default_rng(SEED)
    params = gpu.upload(initialize(actor, data.schema, rng), device)
    prediction = Update(params, args.probe_rate)
    output = Path(args.output)
    output.mkdir(parents=True)
    report = dict(policy=data.meta["policy"], data=checksum(args.data / MANIFEST), adapter=adapter,
                  weights=asdict(weights), settings=vars(args), seed=SEED, history=[])
    audit = next(data.batches(VALIDATION, args.micro_batch))

    def record(phase, number, training, check):
        validation = epoch(actor, params, data, args, weights, check=check)
        row = dict(phase=phase, epoch=number, train=training, validation=validation)
        if not check:
            path = output / f"epoch-{number}.json"
            checkpoint(actor, model, path)
            row.update(model=checksum(path), exportError=verify_export(actor, path, audit))
        report["history"].append(row)
        (output / REPORT).write_text(json.dumps(report, default=str, indent=2, allow_nan=False), encoding="utf8")
        print(phase, number, "validation", validation, flush=True)

    for i in range(args.probe_epochs):
        training = epoch(actor, params, data, args, weights, [prediction], rng, check=True)
        record("probe", i+1, training, True)
    if args.epochs:
        policy = Update(actor.policy + actor.encoder[gpu.SECOND_BLOCK:], args.rate)
        for i in range(args.epochs):
            training = epoch(actor, params, data, args, weights, [policy, prediction], rng)
            record("tune", i+1, training, False)

    return report
