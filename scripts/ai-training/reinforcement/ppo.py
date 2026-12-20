"""PPO-Clip on one fresh batch, regularized against the original E9 policy."""

import argparse
import json
from pathlib import Path

import numpy as np
import torch

from actor_data import collect, sha
from advantage import GAE_LAMBDA
from parity import gpu, TOLERANCE
import optimizer
from value import BATCH, CLIP_NORM, SEED

RATE = 3e-5
CLIP = 0.1
REFERENCE_WEIGHT = 0.02
STOP_KL = 0.015
MAX_CLIPPED = 0.25
DEFAULT_EPOCHS = 1


def pack(rows, ids, advantage, device):
    counts = np.array([len(rows[i].scores) for i in ids])
    size, width = len(ids), int(counts.max())
    valid = np.arange(width) < counts[:, None]
    x = np.zeros((size, width, rows[0].inputs.shape[1]), np.float32)
    offsets = np.zeros((size, width, rows[0].offsets.shape[1]), np.float32)
    scores = np.zeros((size, width), np.float32)
    reference = np.zeros_like(scores)
    chosen = np.zeros_like(scores)
    old = np.empty(size, np.float32)
    for j, i in enumerate(ids):
        row = rows[i]
        n = counts[j]
        x[j, :n], offsets[j, :n], scores[j, :n] = row.inputs, row.offsets, row.scores
        reference[j, :n] = row.reference
        chosen[j, row.selected] = 1
        old[j] = row.log_probability
    mean = (valid / counts[:, None]).astype(np.float32)[:, :, None]
    arrays = (x, offsets, mean, (~valid).astype(np.float32) * gpu.MASK, scores, reference, chosen, old, advantage[ids])

    return tuple(torch.from_numpy(v).to(device) for v in arrays)


def objective(logits, mask, reference, chosen, old, advantage, temperature):
    logp = torch.log_softmax(logits / temperature + mask, dim=1)
    ref = torch.log_softmax(reference / temperature + mask, dim=1)
    diff = (logp * chosen).sum(dim=1) - old
    ratio = torch.exp(diff)
    raw = ratio * advantage
    clipped = torch.clamp(ratio, 1 - CLIP, 1 + CLIP) * advantage
    kl = (ref.exp() * (ref - logp)).sum(dim=1)

    return -torch.minimum(raw, clipped) + REFERENCE_WEIGHT * kl, ratio, kl


def batch(params, rows, ids, advantage, temperature, device, train):
    policy = [torch.from_numpy(p).to(device).requires_grad_(train) for p in params]
    order = sorted(ids, key=lambda i: len(rows[i].scores))
    ratios, divergences, penalties = [], [], []
    for start in range(0, len(order), gpu.MICRO_BATCH):
        chunk = order[start:start + gpu.MICRO_BATCH]
        x, offsets, mean, mask, behavior, reference, *args = pack(rows, chunk, advantage, device)
        logits, _, _ = gpu.action_scores(policy, x, mean, offsets)
        losses, ratio, penalty = objective(logits, mask, reference, *args, temperature)
        previous = torch.log_softmax(behavior / temperature + mask, dim=1)
        current = torch.log_softmax(logits.detach() / temperature + mask, dim=1)
        kl = (previous.exp() * (previous - current)).sum(dim=1)
        penalties.extend(penalty.detach().cpu().numpy())
        if train:
            (losses.sum() / len(ids)).backward()
        ratios.extend(ratio.detach().cpu().numpy())
        divergences.extend(kl.detach().cpu().numpy())

    ratio = np.asarray(ratios, np.float64)
    if not np.all(np.isfinite(divergences + penalties)) or not np.all(np.isfinite(ratio)) or ratio.min() <= 0:
        raise ValueError("Invalid policy distribution")
    stats = dict(kl=float(np.mean(divergences)), referenceKL=float(np.mean(penalties)),
                 approxKL=float(np.mean(ratio - 1 - np.log(ratio))),
                 clipped=float(np.mean(np.abs(ratio - 1) > CLIP)), maxRatioChange=float(np.max(np.abs(ratio - 1))))
    grads = [v.grad.detach().cpu().numpy() for v in policy] if train else None

    return stats, grads


def batches(ids, epochs):
    rng = np.random.default_rng(SEED)
    for epoch in range(1, epochs + 1):
        order = rng.permutation(ids)
        for start in range(0, len(order), BATCH):
            yield epoch, order[start:start + BATCH]


def update(params, rows, advantage, temperature, device, adam, epochs):
    ids = np.arange(len(rows))
    initial, _ = batch(params, rows, ids, advantage, temperature, device, False)
    if initial["maxRatioChange"] >= TOLERANCE:
        raise ValueError(f"Behavior probability mismatch: {initial}")
    steps = []
    stopped = False
    for epoch, group in batches(ids, epochs):
        stats, grads = batch(params, rows, group, advantage, temperature, device, True)
        if max(stats["approxKL"], stats["kl"]) > STOP_KL:
            stopped = True
            break
        norm = float(np.sqrt(sum(np.square(g).sum() for g in grads)))
        if not np.isfinite(norm):
            raise ValueError("Non-finite actor gradients")
        if norm > CLIP_NORM:
            grads = [g * (CLIP_NORM / norm) for g in grads]
        adam.update(params, grads)
        steps.append(dict(stats, epoch=epoch, norm=norm, count=len(group)))

    final, _ = batch(params, rows, ids, advantage, temperature, device, False)
    stable = bool(steps) and max(final["kl"], final["approxKL"]) <= STOP_KL and final["clipped"] < MAX_CLIPPED

    return dict(before=initial, steps=steps, earlyStop=stopped, after=final, stable=stable)


def export(model, params, path):
    for i, layer in enumerate(model["layers"]):
        layer["weights"] = params[2 * i].T.ravel().tolist()
        layer["bias"] = params[2 * i + 1].tolist()
    model["context"]["weights"] = params[-1].T.ravel().tolist()
    path.write_text(json.dumps(model, separators=(",", ":"), allow_nan=False), encoding="utf-8")


def run(folder, critic, output, epochs, previous, learning_rate=None, gae_lambda=GAE_LAMBDA, refit=False, *, memory=None):
    if not 0 <= gae_lambda <= 1:
        raise ValueError("GAE lambda must be between 0 and 1")
    manifest = json.loads((folder / "schedule.json").read_bytes())
    rate = RATE if learning_rate is None else learning_rate
    if not np.isfinite(rate) or rate <= 0:
        raise ValueError("Expected a finite positive learning rate")
    if epochs < 1:
        raise ValueError("Expected a positive epoch count")
    if manifest.get("generation", 1) > 1 and manifest.get("rotate") and previous is None:
        raise ValueError("Missing previous optimizer for rotating PPO run")
    if previous is not None and manifest.get("generation", 1) <= 1:
        raise ValueError("First generation must start with fresh optimizer state")
    output.mkdir()
    device, adapter = gpu.open_device() if memory is None else (memory.actor.device, memory.adapter)
    model, params, rows, advantage, evidence = collect(folder, critic, device, gae_lambda, memory=memory)
    transition = json.loads((critic / "report.json").read_bytes()) if refit else None
    adam = optimizer.resume(params, rate, previous, evidence, allow_rate_change=learning_rate is not None, refit=transition)
    if transition:
        evidence["previousCritic"] = transition["previousCritic"]
    start = adam.step
    result = update(params, rows, advantage, evidence["temperature"], device, adam, epochs)
    settings = dict(learningRate=adam.rate, seed=SEED, clip=CLIP, batch=BATCH, maxGradNorm=CLIP_NORM,
                    stopKL=STOP_KL, referenceWeight=REFERENCE_WEIGHT, gaeLambda=gae_lambda, gamma=1, epochs=epochs)
    path = output / "actor.json"
    export(model, params, path)
    state = dict(start=start, **optimizer.save(adam, output))
    report = dict(**evidence, adapter=adapter, settings=settings, **result, sha256=sha(path), optimizer=state)
    (output / optimizer.REPORT).write_text(json.dumps(report, indent=2, allow_nan=False), encoding="utf-8")
    print(len(result["steps"]), "updates", result["after"], "stable", result["stable"])


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("folder", type=Path)
    parser.add_argument("critic", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--epochs", type=int, default=DEFAULT_EPOCHS)
    parser.add_argument("--previous", type=Path)
    parser.add_argument("--refit", action="store_true", help="Accept a verified critic refit at this checkpoint only")
    parser.add_argument("--gae-lambda", type=float, default=GAE_LAMBDA, help="GAE trace decay in [0, 1]")
    parser.add_argument("--learning-rate", type=float, help="Explicitly set the rate, preserving any restored Adam moments")
    run(**vars(parser.parse_args()))
