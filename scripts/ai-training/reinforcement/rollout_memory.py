"""Keep one generation's frozen encoder outputs until every rollout is complete."""

import hashlib
import json

import numpy as np
import torch

from parity import gpu
from optimizer import checksum


class RolloutMemory:
    def __init__(self, actor, adapter, plan, policy):
        self.actor = actor
        self.adapter = adapter
        self.plan = plan
        self.policy = policy
        self.pending = {}
        self.records = []
        self.digest = hashlib.sha256()

    def remember(self, batch, encoded):
        # Keep unpadded copies on the host. Do not pin entire GPU batches or opponent inputs.
        _, _, zones, inputs, offsets = encoded
        x, p, z = (tensor.cpu().numpy() for tensor in (inputs, offsets, zones))
        for i, row in enumerate(batch):
            key = row["matchId"], row["step"], row["owner"]
            if key in self.pending:
                raise ValueError(f"Duplicate inference input {key}")
            n = len(row["entities"]["refs"])
            self.pending[key] = x[i, :n].copy(), p[i, :n].copy(), z[i].copy()

    def finish_match(self, line, game):
        index = len(self.records) + 1
        if game["match"]["matchId"] != index:
            raise ValueError(f"Expected game {index} in collection order")
        self.digest.update(line)
        self.records.append(game)

    def checked(self, folder):
        complete = json.loads((folder / "complete.json").read_bytes())
        if (not self.plan.get("compact") or self.plan != json.loads((folder / "schedule.json").read_bytes())
                or self.plan["policy"] != checksum(folder / "policy.json")
                or complete["matches"] != len(self.records) or self.digest.hexdigest() != complete["sha256"]):
            raise ValueError("In-memory rollout manifest or trajectory mismatch")

        return self.plan, complete, self.policy

    def encode(self, match_id, rows):
        # Re-evaluate the actor head before training. Nothing here depends on a chosen action or reward.
        items = []
        for row in rows:
            key = match_id, row["step"], row["owner"]
            item = self.pending.pop(key, None)
            if item is None or len(item[0]) != len(row["scores"]):
                raise ValueError(f"Missing or inconsistent inference input {key}")
            items.append(item)

        counts = np.array([len(x) for x, _, _ in items])
        shape = len(rows), int(counts.max())
        inputs = np.zeros((*shape, items[0][0].shape[1]), np.float32)
        offsets = np.zeros((*shape, items[0][1].shape[1]), np.float32)
        for i, (x, p, _) in enumerate(items):
            inputs[i, :len(x)], offsets[i, :len(p)] = x, p
        zones = np.stack([z for _, _, z in items])
        valid = np.arange(shape[1]) < counts[:, None]
        mean = (valid / counts[:, None]).astype(np.float32)[:, :, None]
        x, p, z, mask = (torch.from_numpy(v).to(self.actor.device) for v in (inputs, offsets, zones, mean))
        logits, _, context = gpu.action_scores(self.actor.policy, x, mask, p)

        return logits, context, z, x, p
