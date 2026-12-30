"""Read verified blocks in bounded memory. Fit frequencies only on training data."""
from collections import Counter, defaultdict
from dataclasses import dataclass
from pathlib import Path
import gzip
import hashlib
import json

import numpy as np
import torch

from turnDifference.data import TRAIN, VALIDATION, CONTINUE, FEATURE_FLOOR, signed_log

HORIZONS = ("immediate", "turnEnd", "nextOwn")
TERMINAL = ("win", "loss", "draw")
CLASSES = (CONTINUE, *TERMINAL)
STAGES = ("early", "middle", "late")
SEATS = ("first", "second")
STRATA = 96
MAX_BLOCK = 128
MAX_PACK = 16
TRAIN_SEED = 62033


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


@dataclass(frozen=True)
class Goals:
    delta: np.ndarray
    outcome: np.ndarray


def decode(rows, width):
    delta = np.full((len(rows), len(HORIZONS), width), np.nan)
    outcome = np.zeros((len(rows), len(HORIZONS) + 1), dtype=np.int64)
    for i, r in enumerate(rows):
        if not 0 <= r["selected"] < r["count"] or r["count"] < 2:
            raise ValueError("Illegal recorded action")
        record = r["target"]
        outcome[i, -1] = TERMINAL.index(record["final"])
        if len(record["frames"]) != len(HORIZONS):
            raise ValueError("Wrong horizon count")
        ended = False
        for j, frame in enumerate(record["frames"]):
            if isinstance(frame, str):
                if frame != record["final"]:
                    raise ValueError("Contradictory terminal label")
                outcome[i, j] = CLASSES.index(frame)
                ended = True
            else:
                if ended or len(frame) != width or not all(x is None or type(x) in (int, float) for x in frame):
                    raise ValueError("Invalid future board")
                delta[i, j] = frame
    if np.isinf(delta).any():
        raise ValueError("Non-finite target")

    return Goals(delta, outcome)


def game_cell(r):
    return r["seed"], r["matchId"], r["owner"], r["cell"]


def weights(rows, group_counts, steps):
    # Each game/seat contributes the same total in a given deck/phase/seat cell.
    # Each populated cell contributes 1/96 over one complete training pass.
    sizes = Counter(map(game_cell, rows))
    return np.array([steps / (len(group_counts) * group_counts[r["cell"]] * sizes[game_cell(r)])
                     for r in rows], dtype=np.float64)


def schedule(lengths, steps):
    if len(lengths) < steps or min(lengths) < 1:
        raise ValueError("Empty training block")
    # Shuffle ties and distribute longer games across the active updates.
    rng = np.random.default_rng(TRAIN_SEED)
    order = rng.permutation(len(lengths)).tolist()
    batches = [[] for _ in range(steps)]
    totals = np.zeros(steps, np.int64)
    for i in sorted(order, key=lambda k: -lengths[k]):
        j = int(totals.argmin())
        batches[j].append(i)
        totals[j] += lengths[i]
    assert sorted(i for group in batches for i in group) == list(range(len(lengths)))

    # Do not correlate shard length with the auxiliary warm-up or cosine decay.
    return [batches[i] for i in rng.permutation(steps)]


class Episodes:
    def __init__(self, root, split):
        self.root = Path(root)
        self.split = split
        if split not in (TRAIN, VALIDATION):
            raise ValueError("Unknown split")
        self.cache = self.root / "cache" / ("episodes-" + split)
        manifest = self.root / "results" / ("episodes-" + split + ".json")
        info = json.loads(manifest.read_bytes())
        schema = info["schema"]
        self.fields = schema["fields"]
        self.counts = info["counts"]
        self.games = info["games"]
        self.cells = info["cells"]
        self.support = defaultdict(set)
        self.entries = []
        lock = sha(self.root / "results/episode-inputs.sha256")
        if (info["split"] != split or info["lock"] != lock or len(self.fields) != 24
                or tuple(schema["horizons"]) != HORIZONS or tuple(schema["classes"]) != CLASSES):
            raise ValueError("Wrong trajectory schema or experiment inputs")
        keys = set()
        totals = Counter()
        cells = Counter()
        for part in info["parts"]:
            key = part["key"]
            receipt = self.cache / (key + ".json")
            if key in keys or sha(receipt) != part["receipt"]:
                raise ValueError("Duplicate or changed episode block")
            keys.add(key)
            record = json.loads(receipt.read_bytes())
            if record["key"] != key or record["schema"] != schema or record["lock"] != lock:
                raise ValueError("Mixed episode inputs")
            self.entries.append(record)
            for field, ids in record["observed"].items():
                self.support[field].update(ids)
            totals.update(record["counts"])
            cells.update(record["cells"])
        if (totals != self.counts or cells != self.cells or sum(cells.values()) != totals["eligible"]
                or sum(r["games"] for r in self.entries) != self.games):
            raise ValueError("Incomplete trajectory manifest")

    def lines(self, i, suffix):
        block = self.entries[i]
        path = self.cache / (block["key"] + suffix)
        raw = path.read_bytes()
        if hashlib.sha256(raw).hexdigest() != block["files"][suffix]:
            raise ValueError("Corrupt episode shard")
        lines = gzip.decompress(raw).splitlines()
        if len(lines) != block["counts"]["eligible"]:
            raise ValueError("Missing decision")

        return lines

    def labels(self, i):
        rows = list(map(json.loads, self.lines(i, ".targets.gz")))
        if any(j != r["row"] for j, r in enumerate(rows)):
            raise ValueError("Changed label order")
        # Match IDs alternate who starts. An actor on turn t is also the actor on t+2.
        if any(r["owner"] != (r["matchId"] - 1 + r["turn"] - 1) % 2 for r in rows):
            raise ValueError("Unexpected turn perspective")
        if sum(r["count"] for r in rows) != self.entries[i]["counts"]["candidates"]:
            raise ValueError("Candidate count mismatch")

        return rows

    def statistics(self):
        if self.split != TRAIN:
            raise ValueError("Cannot fit statistics on held-out games")
        shape = (len(HORIZONS), len(self.fields))
        squares = np.zeros(shape)
        observed = np.zeros(shape, np.int64)
        changed = np.zeros_like(observed)
        frequency = np.zeros((len(HORIZONS) + 1, len(CLASSES)), np.int64)
        games = Counter()
        for i in range(len(self.entries)):
            rows = self.labels(i)
            goals = decode(rows, len(self.fields))
            finite = np.isfinite(goals.delta)
            observed += finite.sum(0)
            changed += (finite & (goals.delta != 0)).sum(0)
            squares += np.nansum(signed_log(goals.delta)**2, axis=0)
            for j, col in enumerate(goals.outcome.T):
                frequency[j] += np.bincount(col, minlength=len(CLASSES))
            games.update(k[-1] for k in set(map(game_cell, rows)))
        if not np.all(frequency.sum(1) == self.counts["eligible"]):
            raise ValueError("Missing terminal labels")
        if len(games) != STRATA or set(games) != set(self.cells):
            raise ValueError("Incomplete deck/phase/seat coverage")
        scale = np.sqrt(squares / np.maximum(changed, 1)).clip(min=FEATURE_FLOOR)

        return dict(fields=self.fields, observed=observed.tolist(), changed=changed.tolist(), scale=scale.tolist(),
                    counts=frequency.tolist(), gamesPerCell=dict(sorted(games.items())), decisions=self.counts["eligible"])

    def packed(self, engine, i, group_counts=None, steps=1):
        rows = self.labels(i)
        if group_counts is None:
            unit = np.ones(len(rows))
        else:
            unit = weights(rows, group_counts, steps)
        packets = self.lines(i, ".inputs.gz")
        for start in range(0, len(rows), MAX_BLOCK):
            subset = rows[start:start+MAX_BLOCK]
            raw = list(map(json.loads, packets[start:start+MAX_BLOCK]))
            # Only the public resource fields and input packets reach the network.
            resources = np.array([[x["h"], x["d"], x["f"], x["turn"]] for x in subset], float)
            extra = engine.extra(resources, engine.spec)
            info = [dict(count=x["count"], h=x["h"]) for x in subset]
            batches = []
            order = sorted(range(len(raw)), key=lambda j: len(raw[j]["tokens"]))
            for k in range(0, len(order), MAX_PACK):
                ids = np.array(order[k:k+MAX_PACK])
                batches.append(engine.pack([raw[j] for j in ids], ids, extra, info))
            seq = engine.sequence(batches)
            indices = np.asarray([x["selected"] for x in subset]) + seq[2][:-1]
            assert np.all(indices < seq[2][1:])
            yield batches, seq, torch.from_numpy(indices), subset, torch.from_numpy(unit[start:start+len(subset)])

    def blocks(self, engine, params, i, group_counts, steps):
        for batches, seq, indices, subset, weight in self.packed(engine, i, group_counts, steps):
            hidden = []
            engine.features(batches, params, seq, representations=hidden)
            selected = hidden[0].index_select(0, indices)
            goals = decode(subset, len(self.fields))

            yield selected, goals, weight, sum(b["unknown"] for b in batches)
            del hidden, batches, selected
