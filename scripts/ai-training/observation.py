"""Sparse public state on pre-action tokens. Zero denotes a missing attribute."""

import numpy as np

VERSION = 1


def columns(schema):
    names = schema["columns"]
    if (schema["version"] != VERSION or not names or not all(isinstance(k, str) and k for k in names)
            or len(set(names)) != len(names)):
        raise ValueError("Invalid state schema")
    return len(names)


def unpack(rows, size, width):
    """Keep only present fields, without allocating tokens x vocabulary for each decision."""
    tokens, keys, values = [], [], []
    seen = set()
    for token, fields in rows:
        if (type(token) is not int or not 0 <= token < size or token in seen
                or not fields or len(fields) % 2):
            raise ValueError("Invalid state row")
        seen.add(token)
        indices = fields[::2]
        if len(set(indices)) != len(indices) or any(type(k) is not int or not 0 <= k < width for k in indices):
            raise ValueError("Invalid state field")
        tokens.extend([token] * len(indices))
        keys.extend(indices)
        values.extend(fields[1::2])
    v = np.asarray(values, dtype=np.float32)
    if not np.isfinite(v).all() or not v.all():
        raise ValueError("Invalid sparse state value")
    return np.column_stack((np.asarray(tokens, np.int32), np.asarray(keys, np.int32),
                            np.sign(v) * np.log1p(np.abs(v)))).astype(np.float32)


def pack(items, slots=None):
    """Batch-local dense columns also work on devices without sparse tensor kernels."""
    lengths = [slots or len(item[0]) for item in items]
    counts = [len(item[5]) for item in items]
    rows = np.concatenate([item[5] for item in items])
    offsets = np.repeat(np.cumsum(lengths) - lengths, counts)
    tokens = offsets + rows[:, 0].astype(int)
    active, local = np.unique(rows[:, 1].astype(int), return_inverse=True)
    matrix = np.zeros((sum(lengths), len(active)), np.float32)
    matrix[tokens, local] = rows[:, 2]
    return matrix, active


def project(weights, items):
    matrix, active = pack(items)

    def backward(upstream):
        grad = np.zeros_like(weights)
        grad[active] = matrix.T @ upstream
        return grad

    return matrix @ weights[active], backward
