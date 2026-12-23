"""Training-only contrast between verified immediate defeats and known alternatives."""

import numpy as np

WEIGHT = 1.0


def collect_labels(game, offset, labels):
    steps = dict(game["immediateLosses"])
    for i, (size, selected, _, step, *_) in enumerate(game["labels"]):
        row = steps.pop(str(step), None)
        if row is None:
            continue
        bad, safe = row["defeated"], row["alternatives"]
        ids = bad + safe
        if (not bad or not safe or len(set(ids)) != len(ids)
                or any(type(j) is not int or not 0 <= j < size for j in ids)):
            raise ValueError("Invalid immediate defeat labels")
        labels[offset + i] = (bad, safe, selected in bad)
    if steps:
        raise ValueError("Unmatched immediate defeat label")


def pack(labels, decisions, targets, mask, supervision=None):
    active = [(i, labels[j]) for i, j in enumerate(decisions) if j in labels]
    if not active:
        return None
    known = np.zeros_like(targets)
    alternatives = np.zeros_like(targets)
    weights = np.zeros(len(targets), np.float32)
    for i, (bad, safe, conflict) in active:
        weights[i] = (targets[i].sum() if supervision is None else supervision[i]) * WEIGHT
        known[i].fill(mask)
        alternatives[i].fill(mask)
        known[i, bad + safe] = 0
        alternatives[i, safe] = 0
        if conflict:
            targets[i].fill(0)

    return known, alternatives, weights


def penalty(logits, comparison):
    import torch
    known, alternatives, weights = comparison
    mass = torch.logsumexp(logits + known, dim=1)
    safe = torch.logsumexp(logits + alternatives, dim=1)

    return ((mass - safe) * weights).sum()
