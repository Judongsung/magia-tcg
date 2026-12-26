"""Read paired, compressed replays one block at a time without learning from holdouts."""
from collections import Counter
import gzip
import hashlib
import json

import numpy as np

from optimizer import checksum
from value_data import TRAIN, VALIDATION

FORMAT = "policy-future-v1"
MANIFEST = "manifest.json"
MODEL = "policy.json"


class Dataset:
    def __init__(self, folder):
        self.folder = folder
        self.meta = json.loads((folder / MANIFEST).read_bytes())
        if self.meta["format"] != FORMAT or checksum(folder / MODEL) != self.meta["policy"]:
            raise ValueError("Incompatible future targets or starting policy")
        self.temperature = self.meta["temperature"]
        if not np.isfinite(self.temperature) or self.temperature <= 0:
            raise ValueError("Invalid sampling temperature")
        self.schema = self.meta["targets"]
        self.blocks = self.meta["blocks"]
        self.splits = {}
        for block in self.blocks:
            for seed, split in zip(block["seeds"], block["splits"], strict=True):
                if split not in (TRAIN, VALIDATION) or seed in self.splits:
                    raise ValueError("Invalid or overlapping paired fixture")
                self.splits[seed] = split
        if set(self.splits.values()) != {TRAIN, VALIDATION}:
            raise ValueError("Include both training and validation fixtures")
        if sum(x["games"] for x in self.meta["sources"]) != 2 * len(self.splits):
            raise ValueError("Incomplete game list")

    def batches(self, split, size, rng=None):
        order = np.arange(len(self.blocks))
        if rng is not None:
            rng.shuffle(order)
        for index in order:
            block = self.blocks[index]
            if split not in block["splits"]:
                continue
            data = (self.folder / block["name"]).read_bytes()
            if hashlib.sha256(data).hexdigest() != block["digest"]:
                raise ValueError("Future replay block checksum mismatch")
            rows = []
            expected = ((seed, side) for seed in block["seeds"] for side in (0, 1))
            for line, (seed, side) in zip(gzip.decompress(data).splitlines(), expected, strict=True):
                game = json.loads(line)
                if (game["seed"], game["starter"], game["split"]) != (seed, side, self.splits[seed]):
                    raise ValueError("Reordered fixture or inconsistent game split")
                if game["split"] == split:
                    rows.extend(prepare_game(game))
            if rng is not None:
                rng.shuffle(rows)
            for offset in range(0, len(rows), size):
                yield rows[offset:offset+size]


def prepare_game(game):
    decisions = game["decisions"]
    counts = Counter(r["turn"] for r in decisions)
    for r in decisions:
        n = len(r["scores"])
        if n < 2 or not 0 <= r["selected"] < n or len(r["entities"]["refs"]) != n:
            raise ValueError("Invalid logged decision")
        if r["owner"] != (game["starter"] + r["turn"] - 1) % 2:
            raise ValueError("Expected a decision on the acting player's turn")
        for a, b, vote in r["pairs"]:
            if not (0 <= a < n and 0 <= b < n and a != b and 0 < abs(vote) <= 1):
                raise ValueError("Invalid comparison label")
        r["mass"] = 1 / counts[r["turn"]]

    return decisions


def compress(values):
    x = np.asarray(values, np.float32)
    if not np.isfinite(x).all():
        raise ValueError("Non-finite future state")

    return np.sign(x) * np.log1p(np.abs(x))


def labels(rows, schema, moves, slots):
    """Only the move that occurred receives future labels. Missing horizons have zero weight."""
    count = len(rows)
    scores = np.zeros((count, moves), np.float32)
    chosen = np.zeros_like(scores)
    result = np.zeros((count, 4), np.float32)  # next turn, loss, draw, win
    reply = np.zeros((count, len(schema["replies"])), np.float32)
    events = np.zeros((count, len(schema["events"])), np.float32)
    resources = np.zeros((count, len(schema["resources"])), np.float32)
    objects = np.zeros((count, slots, len(schema["units"])), np.float32)
    weights = np.zeros((count, slots), np.float32)
    pairs = []
    for i, r in enumerate(rows):
        scores[i, :len(r["scores"])] = r["scores"]
        chosen[i, r["selected"]] = 1
        for a, b, vote in r["pairs"]:
            pairs.append((i, a, b, vote))
        t = r["target"]
        end = t["terminal"]
        if end is not None:
            if end not in (-1, 0, 1) or len(t) != 1:
                raise ValueError("Terminal decision cannot have a future position")
            result[i, end + 2] = 1
            continue
        result[i, 0] = 1
        if "first" in t:
            if not 0 <= t["first"] < reply.shape[1]:
                raise ValueError("Invalid first response")
            reply[i, t["first"]] = 1
        events[i] = t["events"]
        resources[i] = compress(t["resources"])
        for token, *values in t["units"]:
            if not 0 <= token < len(r["entities"]["tokens"]) or weights[i, token]:
                raise ValueError("Invalid or duplicate unit label")
            objects[i, token] = compress(values)
            weights[i, token] = 1 / len(t["units"])

    mass = np.asarray([r["mass"] for r in rows], np.float32)
    direction = np.zeros((len(pairs), count * moves), np.float32)
    strength = np.zeros(len(pairs), np.float32)
    for j, (i, a, b, vote) in enumerate(pairs):
        direction[j, i*moves+a] = -np.sign(vote)
        direction[j, i*moves+b] = np.sign(vote)
        strength[j] = abs(vote) * mass[i] / len(rows[i]["pairs"])

    return (scores, chosen, result, reply, events, resources, objects, weights, mass,
            (direction, strength) if pairs else None)
