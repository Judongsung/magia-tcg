"""Clipped policy update shared by critic and group-relative training."""

import numpy as np
import torch

from parity import gpu, TOLERANCE
from value import BATCH, CLIP_NORM, SEED

CLIP = 0.1
REFERENCE_WEIGHT = 0.02
STOP_KL = 0.015
MAX_CLIPPED = 0.25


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
    arrays = (x, offsets, mean, (~valid).astype(np.float32) * gpu.MASK, scores, reference, chosen, old)
    if advantage is not None:
        arrays += (advantage[ids],)

    return tuple(torch.from_numpy(v).to(device) for v in arrays)


def objective(logits, mask, reference, chosen, old, advantage, temperature, reference_weight=REFERENCE_WEIGHT):
    logp = torch.log_softmax(logits / temperature + mask, dim=1)
    ref = torch.log_softmax(reference / temperature + mask, dim=1)
    diff = (logp * chosen).sum(dim=1) - old
    ratio = torch.exp(diff)
    raw = ratio * advantage
    clipped = torch.clamp(ratio, 1 - CLIP, 1 + CLIP) * advantage
    kl = (ref.exp() * (ref - logp)).sum(dim=1)

    return -torch.minimum(raw, clipped) + reference_weight * kl, ratio, kl


def batch(params, rows, ids, advantage, temperature, device, train, reference_weight=REFERENCE_WEIGHT):
    policy = [torch.from_numpy(p).to(device).requires_grad_(train) for p in params]
    order = sorted(ids, key=lambda i: len(rows[i].scores))
    ratios, divergences, penalties = [], [], []
    for start in range(0, len(order), gpu.MICRO_BATCH):
        chunk = order[start:start + gpu.MICRO_BATCH]
        x, offsets, mean, mask, behavior, reference, *args = pack(rows, chunk, advantage, device)
        logits, _, _ = gpu.action_scores(policy, x, mean, offsets)
        losses, ratio, penalty = objective(logits, mask, reference, *args, temperature, reference_weight)
        previous = torch.log_softmax(behavior / temperature + mask, dim=1)
        current = torch.log_softmax(logits.detach() / temperature + mask, dim=1)
        kl = (previous.exp() * (previous - current)).sum(dim=1)
        penalties.extend(penalty.detach().cpu().numpy())
        if train:
            (losses.sum() / len(ids)).backward()
        ratios.extend(ratio.detach().cpu().numpy())
        divergences.extend(kl.detach().cpu().numpy())

    return statistics(policy, ratios, divergences, penalties, train)


def statistics(policy, ratios, divergences, penalties, train):
    ratio = np.asarray(ratios, np.float64)
    if not np.all(np.isfinite(divergences + penalties)) or not np.all(np.isfinite(ratio)) or ratio.min() <= 0:
        raise ValueError("Invalid policy distribution")
    stats = dict(kl=float(np.mean(divergences)), referenceKL=float(np.mean(penalties)),
                 approxKL=float(np.mean(ratio - 1 - np.log(ratio))),
                 clipped=float(np.mean(np.abs(ratio - 1) > CLIP)), maxRatioChange=float(np.max(np.abs(ratio - 1))))
    grads = [v.grad.detach().cpu().numpy() for v in policy] if train else None

    return stats, grads


def batches(ids, epochs, size=BATCH):
    rng = np.random.default_rng(SEED)
    for epoch in range(1, epochs + 1):
        order = rng.permutation(ids)
        for start in range(0, len(order), size):
            yield epoch, order[start:start + size]


def update(params, rows, advantage, temperature, device, adam, epochs, reference_weight=REFERENCE_WEIGHT):
    def evaluate(ids, train):
        return batch(params, rows, ids, advantage, temperature, device, train, reference_weight)

    return train_batches(params, np.arange(len(rows)), evaluate, adam, epochs, BATCH)


def train_batches(params, ids, evaluate, adam, epochs, size):
    initial, _ = evaluate(ids, False)
    if initial["maxRatioChange"] >= TOLERANCE:
        raise ValueError(f"Behavior probability mismatch: {initial}")
    steps = []
    stopped = False
    for epoch, group in batches(ids, epochs, size):
        stats, grads = evaluate(group, True)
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

    final, _ = evaluate(ids, False)
    stable = bool(steps) and max(final["kl"], final["approxKL"]) <= STOP_KL and final["clipped"] < MAX_CLIPPED

    return dict(before=initial, steps=steps, earlyStop=stopped, after=final, stable=stable)
