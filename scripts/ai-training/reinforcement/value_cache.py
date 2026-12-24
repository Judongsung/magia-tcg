"""Store only the frozen pre-action context and zone summaries for the critic."""

import json

import numpy as np
import torch

from parity import FrozenPolicy, TOLERANCE

CHECK_INTERVAL = 100
KEY_FIELDS = ("matchId", "step", "owner")
FEATURES = "features.f32"
LAYOUT = "layout.json"


class ValueCache:
    def __init__(self, folder, model, verify):
        torch.set_num_threads(1)
        self.cpu = FrozenPolicy(model, "cpu")
        self.interval = 1 if verify else CHECK_INTERVAL
        self.folder = folder
        self.batches = self.checked = self.error = 0
        self.rows = []

    def remember(self, batch, encoded):
        context, zones = (x.cpu().numpy() for x in encoded[1:3])
        if self.batches % self.interval == 0:
            cpu = self.cpu.evaluate(batch)
            for left, right in zip(cpu, (encoded[0].cpu().numpy(), context, zones), strict=True):
                error = float(np.abs(left - right).max())
                if not error < TOLERANCE:
                    raise ValueError(f"Value batch {self.batches} CPU/GPU mismatch: {error}")
                self.error = max(self.error, error)
            self.checked += len(batch)
        keys = np.asarray([[r[k] for k in KEY_FIELDS] for r in batch], np.int64)
        rows = np.column_stack((keys.astype(np.float32), context, zones))
        if not np.isfinite(rows).all() or not np.array_equal(keys, rows[:, :len(KEY_FIELDS)]):
            raise ValueError("Invalid value inputs or inexact decision keys")
        self.rows.append(rows)
        self.batches += 1

    def finish(self):
        rows = np.concatenate(self.rows)
        rows.astype("<f4", copy=False).tofile(self.folder / FEATURES)
        layout = dict(shape=rows.shape, checked=self.checked, maxError=self.error, interval=self.interval)
        (self.folder / LAYOUT).write_text(json.dumps(layout), encoding="utf-8")
