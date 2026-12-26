"""Check the saved rollout probabilities against the DirectML policy before any updates."""

import hashlib
import json
import sys
from pathlib import Path

import numpy as np
import torch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import directml_policy as gpu
import entity_encoder as ee
import observation
from definition_encoder import Definitions

TOLERANCE = 1e-4
MIN_DECISIONS = 100


def matrix(flat, outputs):
    return np.asarray(flat, np.float32).reshape(outputs, -1).T.copy()


def policy_layers(model, device):
    dense = []
    for layer in model["layers"]:
        dense.extend([matrix(layer["weights"], layer["outputs"]), np.asarray(layer["bias"], np.float32)])
    dense.append(matrix(model["context"]["weights"], model["layers"][1]["outputs"]))
    return [torch.from_numpy(array).to(device) for array in dense]


class FrozenPolicy:
    def __init__(self, model, device):
        context = model["context"]
        spec = context["entities"]
        if context["method"] != ee.MEAN or spec["method"] != ee.ATTENTION or spec.get("actions"):
            raise ValueError("Expected mean-pooled object attention without action attention")
        self.device = device
        self.mean = np.asarray(model["mean"], np.float32)
        self.scale = np.asarray(model["inverseStd"], np.float32)
        self.clip = model["clip"]
        self.columns = spec["columns"]
        self.shared = ee.zone_count(self.columns)
        self.types = spec["relations"]["types"]
        self.heads = spec["heads"]
        self.state_width = observation.columns(spec["observation"])
        width = spec["width"]
        first = model["layers"][0]
        self.policy = policy_layers(model, device)

        sizes = [width, first["outputs"], 3 * width, width, ee.EXPANSION * width, width]
        matrices = [matrix(values, size) for values, size in zip(spec["matrices"], sizes, strict=True)]
        matrices.append(np.asarray(spec["relations"]["weights"], np.float32).reshape(len(self.types), self.heads))
        if "secondBlock" in spec:
            block = spec["secondBlock"]
            matrices.extend(matrix(v, size) for v, size in zip(block["matrices"], sizes[2:], strict=True))
            matrices.append(np.asarray(block["relationWeights"], np.float32).reshape(len(self.types), self.heads))
            pool = spec["zonePooling"]
            matrices.append(np.asarray(pool["queries"], np.float32).reshape(self.shared, width))
            matrices.append(matrix(pool["output"], width).reshape(width + 1 + self.heads, width))
        elif "zonePooling" in spec:
            raise ValueError("Zone pooling requires the second attention block")
        self.encoder = [torch.from_numpy(array).to(device) for array in matrices]
        self.state = np.asarray(spec["observation"]["weights"], np.float32).reshape(self.state_width, width)
        table = dict(spec["definitions"])
        weights = np.asarray(table.pop("weights"), np.float32).reshape(-1, width)
        self.definitions = Definitions(json.dumps(table).encode(), width)
        self.lookup, _ = self.definitions.lookup(weights)

    def encode(self, records):
        return self.encode_actions(records)[:5]

    def prepare(self, records):
        """Pack observations only. Future outcomes and selection labels stay on the host."""
        items = list(ee.iter_rows((r["entities"] for r in records), self.columns, self.types,
                                 self.definitions, self.state_width))
        counts = np.array([item[2] for item in items])
        starts = counts.cumsum() - counts
        x = np.concatenate([np.asarray(r["rows"], np.float32).reshape(n, len(self.mean))
                            for r, n in zip(records, counts, strict=True)])
        x = np.clip((x - self.mean) * self.scale, -self.clip, self.clip)
        ids = np.arange(len(items))
        batch = gpu.pack(items, self.shared, len(self.types), x, starts, starts, np.ones(len(items)), ids)
        offsets = np.zeros_like(batch[0], shape=(*batch[0].shape[:2], self.lookup.shape[1]))
        for i, item in enumerate(items):
            offsets[i, :len(item[4])] = self.lookup[item[4]]
        values, keys = observation.pack(items, offsets.shape[1])
        offsets += (values @ self.state[keys]).reshape(offsets.shape)
        tensors = gpu.upload(batch, self.device)

        return tensors, torch.from_numpy(offsets).to(self.device)

    @torch.no_grad()
    def encode_actions(self, records):
        tensors, offsets = self.prepare(records)
        projected, _, zones = gpu.encode_objects(tensors, self.encoder, self.heads, self.shared, offsets)
        logits, actions, hidden = gpu.action_scores(self.policy, tensors[4], tensors[5], projected)
        return logits, hidden, zones, tensors[4], projected, actions

    def evaluate(self, records):
        logits, hidden, zones, _, _ = self.encode(records)
        return logits.cpu().numpy(), hidden.cpu().numpy(), zones.cpu().numpy()


def checked_policy(folder):
    manifest = json.loads((folder / "schedule.json").read_bytes())
    complete = json.loads((folder / "complete.json").read_bytes())
    policy = (folder / "policy.json").read_bytes()
    with (folder / "games.jsonl").open("rb") as stream:
        if hashlib.file_digest(stream, "sha256").hexdigest() != complete["sha256"]:
            raise ValueError("Trajectory checksum mismatch")
    if hashlib.sha256(policy).hexdigest() != manifest["policy"]:
        raise ValueError("Policy checksum mismatch")

    return manifest, complete, json.loads(policy)


def output_errors(records, logits, temperature):
    errors = []
    for row, padded in zip(records, logits, strict=True):
        scores = padded[:len(row["scores"])].astype(np.float64)
        scaled = scores / temperature
        logprob = scaled[row["selected"]] - np.logaddexp.reduce(scaled)
        errors.append([np.max(np.abs(scores - row["scores"])), abs(logprob - row["oldLogProbability"])])

    return errors


def check(folder):
    manifest, _, policy = checked_policy(folder)
    device, adapter = gpu.open_device()
    network = FrozenPolicy(policy, device)
    errors = []
    records = []
    with (folder / "games.jsonl").open(encoding="utf-8") as stream:
        for line in stream:
            game = json.loads(line)
            choices = game["decisions"]
            if choices:
                records.extend(r for i, r in enumerate(choices)
                               if i == len(choices) // 2 or r["outOfTurn"] or r["sampled"])

    if len(records) < MIN_DECISIONS:
        raise ValueError("Insufficient validation decisions")
    for start in range(0, len(records), gpu.MICRO_BATCH):
        batch = records[start:start + gpu.MICRO_BATCH]
        logits, _, _ = network.evaluate(batch)
        errors.extend(output_errors(batch, logits, manifest["temperature"]))

    score_error, probability_error = np.max(errors, axis=0)
    result = dict(adapter=adapter, decisions=len(errors), maxLogitError=float(score_error),
                  maxLogProbabilityError=float(probability_error))
    print(result)
    if not np.all(np.asarray(errors) < TOLERANCE):
        raise ValueError("Policy outputs disagree with rollout")
    (folder / "parity.json").write_text(json.dumps(result, indent=2), encoding="utf-8")


if __name__ == "__main__":
    check(Path(sys.argv[1]))
