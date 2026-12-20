"""Warm-start an E9 critic without changing the coordinate system of its inputs."""

from dataclasses import replace

import numpy as np
import torch

from parity import TOLERANCE
from value import SEED, critic_logits, train_epoch
from network import Adam, forward

RATE = 1e-4
KEYS = ("w1", "b1", "w2", "b2")


class WarmCritic:
    def __init__(self, path, first):
        with np.load(path, allow_pickle=False) as saved:
            self.mean = saved["mean"]
            self.inverse = saved["inverse"]
            self.clip = saved["clip"]
            self.params = [saved[key] for key in KEYS]
        self.optimizer = Adam(self.params, RATE)
        self.next_generation = first

    def scale(self, x):
        return np.clip((x - self.mean) * self.inverse, -self.clip, self.clip)

    def score(self, generation, x):
        if generation != self.next_generation:
            raise ValueError("Evaluate only the next unseen generation")

        return forward(self.params, self.scale(x))[1]

    def advance(self, generations, batch, device):
        if not generations or list(generations) != list(range(self.next_generation, self.next_generation + len(generations))):
            raise ValueError("Expected consecutive, unused generations")
        if not len(batch.x) or not np.isfinite(batch.x).all() or not np.all(batch.weights > 0):
            raise ValueError("Missing or invalid critic observations")
        data = replace(batch, x=self.scale(batch.x))
        rng = np.random.default_rng([SEED, self.next_generation])
        train_epoch(self.params, self.optimizer, data, rng, device)
        tensors = [torch.from_numpy(p).to(device) for p in self.params]
        error = float(np.max(np.abs(critic_logits(tensors, data.x, device).cpu().numpy()
                                    - forward(self.params, data.x)[1])))
        if not error < TOLERANCE:
            raise ValueError(f"Critic predictions differ across devices: {error}")
        self.next_generation += len(generations)

        return error

    def export(self, path):
        np.savez(path, mean=self.mean, inverse=self.inverse, clip=self.clip,
                 **dict(zip(KEYS, self.params, strict=True)))
