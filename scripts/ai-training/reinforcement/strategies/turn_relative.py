"""Offline turn comparisons. Clip the geometric mean likelihood change, not a product of step ratios."""

from dataclasses import dataclass

import numpy as np
import torch

from training.clipped import pack, statistics, CLIP, REFERENCE_WEIGHT
from parity import gpu

POSITIONS_PER_BATCH = 4


@dataclass
class Turn:
    decisions: list
    lengths: list
    advantages: np.ndarray


def relative_returns(winners, owner):
    # Average within a branch across matched worlds BEFORE credit assignment.
    outcomes = np.array([[0 if w is None else 1 if w == owner else -1 for w in runs]
                         for runs in winners], np.float32)
    scores = outcomes.mean(axis=1)
    if len(scores) == 1:
        return np.zeros_like(scores)

    return scores - (scores.sum() - scores) / (len(scores) - 1)


def pooling(lengths):
    # One row per alternative. Each world has equal mass within that row.
    total = sum(sum(group) for group in lengths)
    matrix = np.zeros((len(lengths), total), np.float32)
    start = 0
    for index, worlds in enumerate(lengths):
        if not worlds or min(worlds) <= 0:
            raise ValueError("Empty turn trajectory")
        for size in worlds:
            matrix[index, start:start+size] = 1 / (len(worlds) * size)
            start += size

    return matrix


def objective(change, kl, weights, advantages):
    # Interventions are deliberately diverse. The reference scores are an
    # anchor for this local surrogate, not probabilities of the proposal sampler.
    ratio = torch.exp((weights * change).sum(dim=1))
    clipped = torch.clamp(ratio, 1 - CLIP, 1 + CLIP)
    loss = -torch.minimum(advantages * ratio, advantages * clipped)
    penalty = (weights * kl).sum(dim=1)

    return (loss + REFERENCE_WEIGHT * penalty).mean(), ratio, penalty


def turn_batch(params, turns, ids, temperature, device, train):
    policy = [torch.from_numpy(p).to(device).requires_grad_(train) for p in params]
    ratios, divergences = [], []
    for idx in ids:
        turn = turns[idx]
        rows = turn.decisions
        changes, kls = [], []
        for start in range(0, len(rows), gpu.MICRO_BATCH):
            chunk = np.arange(start, min(len(rows), start + gpu.MICRO_BATCH))
            x, offsets, mean, mask, _, ref, chosen, *_ = pack(rows, chunk, None, device)
            scores, _, _ = gpu.action_scores(policy, x, mean, offsets)
            logp = torch.log_softmax(scores / temperature + mask, dim=1)
            base = torch.log_softmax(ref / temperature + mask, dim=1)
            changes.append(((logp - base) * chosen).sum(dim=1))
            kls.append((base.exp() * (base - logp)).sum(dim=1))

        weights = torch.from_numpy(pooling(turn.lengths)).to(device)
        advantage = torch.from_numpy(turn.advantages).to(device)
        loss, ratio, kl = objective(torch.cat(changes), torch.cat(kls), weights, advantage)
        if train:
            (loss / len(ids)).backward()
        ratios.extend(ratio.detach().cpu().numpy())
        divergences.extend(kl.detach().cpu().numpy())

    return statistics(policy, ratios, divergences, divergences, train)
