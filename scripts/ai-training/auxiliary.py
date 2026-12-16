"""Training-only prediction of relative changes across moves in the same position."""

from dataclasses import dataclass
import json

import numpy as np

IMMEDIATE = "immediate"
SHUFFLED = "shuffled"
TURN = "turn"
MODES = (IMMEDIATE, SHUFFLED, TURN)
WEIGHT = 0.25
HORIZONS = 2


@dataclass
class Transitions:
    counts: np.ndarray
    offsets: np.ndarray
    targets: np.ndarray

    def batch(self, indices, starts):
        # The policy still sees every action. Only these rows have simulator labels.
        valid = self.counts[indices] > 0
        selected = indices[valid]
        counts = self.counts[selected]
        mask = np.arange(self.offsets.shape[1]) < counts[:, None]
        ids = (starts[valid, None] + self.offsets[selected])[mask]
        return ids, counts, self.targets[selected][mask], valid


def load_transitions(folder, split, schema, data, mode, seed):
    width = len(schema["columns"])
    limit = schema["candidates"]
    shape = (len(data.counts), limit)
    counts = np.zeros(shape[0], dtype=np.int32)
    offsets = np.zeros(shape, dtype=np.int32)
    targets = np.zeros((*shape, HORIZONS, width), dtype=np.float32)
    rng = np.random.default_rng(seed)
    cursor = 0
    with (folder / (split + ".jsonl")).open() as labels, (folder / (split + ".transitions.jsonl")).open() as changes:
        for line, record in zip(labels, changes, strict=True):
            game, rollout = json.loads(line), json.loads(record)
            if game["hash"] != rollout["hash"]:
                raise ValueError("Mismatched transition game")
            steps = rollout["steps"]
            for size, _, _, step, *_ in game["labels"]:
                i = cursor
                cursor += 1
                row = steps.pop(str(step), None)
                if row is None:
                    continue
                ids = row["indices"]
                n = len(ids)
                y = np.asarray(row["outcomes"], dtype=np.float32)
                if (not 2 <= n <= limit or len(set(ids)) != n or size != data.counts[i]
                        or any(type(j) is not int or not 0 <= j < size for j in ids)
                        or y.shape != (n, HORIZONS, width) or not np.isfinite(y).all()):
                    raise ValueError("Invalid candidate transition")
                if mode == SHUFFLED:
                    # A nonzero cyclic shift preserves the set of labels without fixed points.
                    y = np.roll(y, rng.integers(1, n), axis=0)
                counts[i] = n
                offsets[i, :n] = ids
                targets[i, :n] = y
            if steps:
                raise ValueError("Unmatched transition step")
    if cursor != len(counts) or not counts.any():
        raise ValueError("Incomplete transition data")
    # Compress outliers before centering, without learning scales from held-out games.
    y = targets.reshape(*shape, -1) if mode == TURN else targets[:, :, 0]
    return Transitions(counts, offsets, np.sign(y) * np.log1p(np.abs(y)))


def center(x, counts):
    starts = np.cumsum(counts) - counts
    means = np.add.reduceat(x, starts) / counts[:, None].astype(x.dtype)
    return x - np.repeat(means, counts, axis=0)


def auxiliary_loss(hidden, head, sample, weights):
    """Mean squared error of within-decision contrasts. No shared bias is needed."""
    indices, counts, targets, valid = sample
    upstream = np.zeros_like(hidden)
    if not len(indices):
        return 0., upstream, np.zeros_like(head)
    z = hidden[indices]
    residual = center(z @ head - targets, counts)
    scales = np.repeat(weights[valid] / counts.astype(weights.dtype), counts)
    delta = residual * scales[:, None] / (len(weights) * head.shape[1])
    upstream[indices] = delta @ head.T

    return float(np.sum(delta * residual) / 2), upstream, z.T @ delta
