"""Project the static rule table once per batch. Row zero means empty or hidden."""

import hashlib
import json

import numpy as np

VERSION = 1
OBJECT_VERSION = 3


def sparse_rows(rows, width, padding=0):
    matrix = np.zeros((len(rows) + padding, width), np.float32)
    for index, features in enumerate(rows, start=padding):
        seen = set()
        if not features:
            raise ValueError("Missing definition features")
        for column, value in features:
            if (type(column) is not int or not 0 <= column < width or column in seen
                    or type(value) not in (int, float)):
                raise ValueError("Invalid rule feature")
            matrix[index, column] = value
            seen.add(column)
    if not np.isfinite(matrix).all():
        raise ValueError("Non-finite rule features")

    return matrix


class Definitions:
    def __init__(self, path, width):
        raw = path if isinstance(path, bytes) else path.read_bytes()
        self.digest = hashlib.sha256(raw).hexdigest()
        self.table = json.loads(raw)
        records, columns = self.table["records"], self.table["columns"]
        parts = self.table.get("parts")
        if (self.table["version"] != (OBJECT_VERSION if parts else VERSION)
                or not records or not columns or len(set(columns)) != len(columns)
                or any(r["kind"] not in ("hero", "card") for r in records)
                or len({(r["kind"], r["id"]) for r in records}) != len(records)):
            raise ValueError("Invalid definition catalog")
        self.parts = sparse_rows(parts, len(columns)) if parts else None
        options = self.table.get("options", [])
        if not isinstance(options, list) or (not parts and "options" in self.table):
            raise ValueError("Invalid option table")
        self.matrix = sparse_rows([r["features"] for r in records + options], len(parts or columns), 1)
        self.shape = (len(columns), width)
        self.gpu_matrix = None
        self.gpu_parts = None

    def lookup(self, params):
        hidden = np.tanh(self.parts @ params) if self.parts is not None else params
        return self.matrix @ hidden, hidden

    def indices(self, row, size):
        ids = np.asarray(row["definitions"])
        if ids.shape != (size,) or ids.dtype.kind not in "iu" or ids.min() < 0 or ids.max() >= len(self.matrix):
            raise ValueError("Invalid definition index")
        for zone in row["zones"][:2]:
            hero = ids[zone[0]]
            if not hero or hero > len(self.table["records"]) or self.table["records"][hero - 1]["kind"] != "hero":
                raise ValueError("Missing hero definition")
        return ids.astype(np.int32)

    def project(self, params, items):
        indices = np.concatenate([item[4] for item in items])
        values, hidden = self.lookup(params)

        def backward(upstream):
            pooled = np.zeros_like(values)
            np.add.at(pooled, indices, upstream)
            grad = self.matrix.T @ pooled
            if self.parts is not None:
                return self.parts.T @ (grad * (1 - hidden ** 2))
            return grad

        return values[indices], backward

    def export(self, weights):
        return dict(self.table, weights=weights.ravel().tolist())
