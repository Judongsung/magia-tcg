"""Shared nonlinear projection of selected cards, with one output map per role."""
from dataclasses import dataclass
import json

import numpy as np
from samples import TRAIN

BEFORE = "before"
AFTER = "after"
METHODS = (BEFORE, AFTER)
WIDTH = 16


def gather(offsets, indices):
    sizes = offsets[indices + 1] - offsets[indices]
    owners = np.repeat(np.arange(len(indices)), sizes)
    starts = np.cumsum(sizes) - sizes
    return np.arange(len(owners)) + (offsets[indices] - starts)[owners], owners


@dataclass
class SelectionData:
    cards: np.ndarray
    row_offsets: np.ndarray
    groups: np.ndarray
    roles: np.ndarray
    references: np.ndarray
    columns: list

    def batch(self, data, indices):
        rows, _ = gather(np.append(data.starts, len(data.x)), indices)
        group_ids, owners = gather(self.row_offsets, rows)
        refs, membership = gather(self.groups, group_ids)
        counts = self.groups[group_ids + 1] - self.groups[group_ids]
        return self.cards[self.references[refs]], membership, counts, self.roles[group_ids], owners, len(rows)


def load_cards(folder, split, data, roles, columns=None):
    if not roles or len(set(roles)) != len(roles):
        raise ValueError("Missing or duplicate selection roles")
    attrs, refs, group_roles, owners, offsets = [], [], [], [], [0]
    cursor = 0
    with ((folder / (split + ".jsonl")).open(encoding="utf-8") as labels,
          (folder / (split + ".cards.jsonl")).open(encoding="utf-8") as cards):
        for line, record in zip(labels, cards, strict=True):
            game, choices = json.loads(line), json.loads(record)
            if game["hash"] != choices["hash"]:
                raise ValueError("Mismatched card selection game")
            steps = choices["steps"]
            for size, _, _, step, *_ in game["labels"]:
                i = cursor
                cursor += 1
                row = steps.pop(str(step), None)
                if row is None:
                    continue
                base = len(attrs)
                attrs.extend(row["cards"])
                seen = set()
                for candidate, role, ids in row["groups"]:
                    if (type(candidate) is not int or not 0 <= candidate < size or size != data.counts[i]
                            or role not in roles or not ids or (candidate, role) in seen
                            or any(type(j) is not int or not 0 <= j < len(row["cards"]) for j in ids)):
                        raise ValueError("Invalid selected card reference")
                    seen.add((candidate, role))
                    owners.append(data.starts[i] + candidate)
                    group_roles.append(roles.index(role))
                    refs.extend(base + j for j in ids)
                    offsets.append(len(refs))
            if steps:
                raise ValueError("Unmatched card selection step")
    if cursor != len(data.counts) or not np.all(np.diff(owners) >= 0):
        raise ValueError("Incomplete or unordered card selections")

    # Fit vocabulary only on training games. Unseen effects retain their other known attributes.
    if columns is None:
        columns = sorted({key for a in attrs for key in a})
    if not columns:
        raise ValueError("No selected card attributes in training data")
    keys = {key: i for i, key in enumerate(columns)}
    x = np.zeros((len(attrs), len(keys)), np.float32)
    for i, card in enumerate(attrs):
        for k, v in card.items():
            if k in keys:
                x[i, keys[k]] = v
    if not np.isfinite(x).all():
        raise ValueError("Non-finite card attribute")
    row_offsets = np.r_[0, np.cumsum(np.bincount(np.asarray(owners, dtype=int), minlength=len(data.x)))]
    return SelectionData(np.sign(x) * np.log1p(np.abs(x)), row_offsets, np.asarray(offsets),
                         np.asarray(group_roles, dtype=int), np.asarray(refs, dtype=int), columns)


def initialize(columns, roles, hidden, seed):
    rng = np.random.default_rng(seed)
    matrix = rng.normal(0, .25, (len(columns), WIDTH)).astype(np.float32)
    # Start from exactly the same scores as the control.
    return [matrix, np.zeros(WIDTH, np.float32), np.zeros((len(roles), WIDTH, hidden), np.float32)]


def project(params, batch, method, *, evaluating=False):
    w, b, projection = params
    x, membership, counts, roles, owners, rows = batch
    offsets = np.zeros((rows, projection.shape[2]), dtype=x.dtype)

    def average(values):
        return np.add.reduceat(values, np.cumsum(counts) - counts) / counts[:, None].astype(x.dtype)

    def multiply(inputs, matrix):
        # Duplicate selections must reach first_maximum with identical offsets.
        # BLAS can round a tail block differently from the rest of the batch.
        if evaluating:
            return np.einsum("ij,jk->ik", inputs, matrix)
        return inputs @ matrix

    inputs = average(x) if method == BEFORE else x
    z = np.maximum(multiply(inputs, w) + b, 0)
    grouped = z if method == BEFORE else average(z)
    for role in np.unique(roles):
        mask = roles == role
        offsets[owners[mask]] += multiply(grouped[mask], projection[role])

    def backward(delta):
        dz = np.zeros_like(grouped)
        grad = np.zeros_like(projection)
        for role in np.unique(roles):
            mask = roles == role
            upstream = delta[owners[mask]]
            grad[role] = grouped[mask].T @ upstream
            dz[mask] = upstream @ projection[role].T
        if method == AFTER:
            dz = (dz / counts[:, None].astype(x.dtype))[membership]
        dz *= z > 0
        return [inputs.T @ dz, dz.sum(axis=0), grad]

    return offsets, backward


def export(params, columns, roles, method):
    w, b, projection = params
    return dict(method=method, columns=columns, roles=roles, weights=w.T.ravel().tolist(), bias=b.tolist(),
                projection=projection.transpose(0, 2, 1).ravel().tolist())


class Encoder:
    def __init__(self, folder, roles, training, hidden, seed, method):
        self.folder, self.roles, self.method = folder, roles, method
        self.columns = None
        self.tables = {}
        self.load(TRAIN, training)
        self.params = initialize(self.columns, roles, hidden, seed + 2)

    def load(self, split, data):
        table = load_cards(self.folder, split, data, self.roles, self.columns)
        self.columns = table.columns
        self.tables[id(data)] = table

    def release(self):
        self.tables.clear()

    def project(self, data, batch, *, evaluating=False):
        selections = self.tables[id(data)].batch(data, batch)
        return project(self.params, selections, self.method, evaluating=evaluating)

    def export(self):
        return export(self.params, self.columns, self.roles, self.method)
