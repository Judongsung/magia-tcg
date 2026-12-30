"""Measure policy movement with both the loss weights and the raw sample counts."""
import numpy as np

from training.clipped import MAX_CLIPPED, STOP_KL

FIELDS = ("kl", "approxKL", "clipped", "changed")


def metrics(values):
    return {name: float(v) for name, v in zip(FIELDS, values, strict=True)}


def kl_limit(row):
    return max(row["kl"], row["approxKL"]) > STOP_KL


def stop_before_update(values, weight):
    unweighted = metrics(values[:, :4].mean(axis=0))
    weighted = metrics(np.average(values[:, :4], axis=0, weights=weight))
    if kl_limit(unweighted) or kl_limit(weighted):
        return dict(raw=unweighted, weighted=weighted)

    return None


class Drift:
    def __init__(self, groups):
        self.index = {name: i for i, name in enumerate(sorted(groups))}
        self.raw = np.zeros(4)
        self.cells = np.zeros((len(groups), 5))
        self.count = 0
        self.maximum = 0.

    def add(self, rows, data, weights):
        self.raw += data[:, :4].sum(axis=0)
        self.count += len(rows)
        self.maximum = max(self.maximum, float(data[:, 4].max()))
        keys = [self.index[r["cell"]] for r in rows]
        np.add.at(self.cells, keys, np.column_stack((data[:, :4], np.ones(len(rows)))) * weights[:, None])

    def summary(self):
        raw = metrics(self.raw / self.count)
        mass = self.cells[:, -1]
        if not np.allclose(mass, mass.mean(), rtol=0., atol=1e-8) or np.min(mass) <= 0:
            raise ValueError("Unequal deck/phase/seat weights")
        by_cell = self.cells[:, :4] / mass[:, None]
        weighted = metrics(by_cell.mean(axis=0))
        stable = all(not kl_limit(m) and m["clipped"] < MAX_CLIPPED for m in (raw, weighted))
        cells = {name: metrics(by_cell[i]) for name, i in self.index.items()}

        return dict(**raw, weighted=weighted, strata=cells, maxRatioChange=self.maximum, stable=bool(stable))
