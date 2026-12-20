"""Project the static rule table once per batch. Row zero means empty or hidden."""

import hashlib
import json

import numpy as np

VERSION = 1


class Definitions:
    def __init__(self, path, width):
        raw = path if isinstance(path, bytes) else path.read_bytes()
        self.digest = hashlib.sha256(raw).hexdigest()
        self.table = json.loads(raw)
        records, columns = self.table["records"], self.table["columns"]
        if (self.table["version"] != VERSION or not records or not columns or len(set(columns)) != len(columns)
                or len({(r["kind"], r["id"]) for r in records}) != len(records)):
            raise ValueError("Invalid definition catalog")
        self.matrix = np.zeros((len(records) + 1, len(columns)), np.float32)
        for index, record in enumerate(records, start=1):
            seen = set()
            if not record["features"] or record["kind"] not in ("hero", "card"):
                raise ValueError("Missing definition features")
            for column, value in record["features"]:
                if (type(column) is not int or not 0 <= column < len(columns) or column in seen
                        or type(value) not in (int, float)):
                    raise ValueError("Invalid rule feature")
                self.matrix[index, column] = value
                seen.add(column)
        if not np.isfinite(self.matrix).all():
            raise ValueError("Non-finite rule features")
        self.shape = (len(columns), width)
        self.gpu_matrix = None

    def indices(self, row, size):
        ids = np.asarray(row["definitions"])
        if ids.shape != (size,) or ids.dtype.kind not in "iu" or ids.min() < 0 or ids.max() >= len(self.matrix):
            raise ValueError("Invalid definition index")
        for zone in row["zones"][:2]:
            hero = ids[zone[0]]
            if not hero or self.table["records"][hero - 1]["kind"] != "hero":
                raise ValueError("Missing hero definition")
        return ids.astype(np.int32)

    def project(self, params, items):
        indices = np.concatenate([item[4] for item in items])
        values = self.matrix @ params

        def backward(upstream):
            pooled = np.zeros_like(values)
            np.add.at(pooled, indices, upstream)
            return self.matrix.T @ pooled

        return values[indices], backward

    def export(self, weights):
        return dict(self.table, weights=weights.ravel().tolist())
