"""Read E34 on-policy shards. The end result is a reward, never an input feature."""
import base64
from collections import Counter
from dataclasses import dataclass
import gzip
import hashlib
import json

import numpy as np
import torch

from fullGames.dataset import STRATA, game_cell, weights
from fullGames.objective import CLASS_WIDTHS, EMBEDDING
from turnDifference.loss import normalize

STATE_WIDTH = 56
BOARD_OUTPUTS = 72
OUTPUTS = BOARD_OUTPUTS + sum(CLASS_WIDTHS)
INPUTS = EMBEDDING + STATE_WIDTH + OUTPUTS
MIN_STD = 1e-3
CLIP_INPUT = 4.
LOG_TOLERANCE = 1e-4


def sha(data):
    return hashlib.sha256(data).hexdigest()


def read(path):
    return json.loads(path.read_bytes())


def encode_forecasts(raw, head):
    # Identical to the frozen EpisodeHead. No simulation, post-action data,
    # chosen index, winner, seed or deck identity is accessible here.
    h = normalize(raw, head["epsilon"])
    values = h @ head["weight"] + head["bias"]
    board = values[:, :BOARD_OUTPUTS]
    classes = values[:, BOARD_OUTPUTS:].split(CLASS_WIDTHS, dim=1)

    return torch.cat([h, board, *(torch.softmax(v, 1) for v in classes)], dim=1)


def returns(owners, winner):
    if winner is not None and winner not in (0, 1):
        raise ValueError("Unknown winner")

    return [0 if winner is None else (1 if owner == winner else -1) for owner in owners]


@dataclass
class Shard:
    rows: list
    inputs: torch.Tensor
    old: torch.Tensor
    offsets: np.ndarray
    reward: torch.Tensor
    behavior: torch.Tensor
    selected: torch.Tensor


def load_shard(games, plan, first, head):
    rows, rewards, packets = [], [], []
    for i, game in enumerate(games):
        n = first + i
        match = game["match"]
        deal = plan["schedule"][n // 2]
        actions = game["actions"]
        if (match["matchId"] != n + 1 or match["startingPlayer"] != n % 2 or match.get("error")
                or match["deckIds"] != deal["deckIds"] or match["seed"] != deal["seed"]
                or match["actionCount"] != len(actions) or not match["result"]):
            raise ValueError(f"Invalid episode {n+1}")
        last = 0
        for row in game["rows"]:
            step, owner = row["step"], row["owner"]
            if not last < step <= len(actions) or owner not in (0, 1) or actions[step-1]["owner"] != owner:
                raise ValueError("Bad decision sequence")
            last = step
            row = dict(row, seed=match["seed"], matchId=match["matchId"])
            packet = np.frombuffer(base64.b64decode(row.pop("inputs"), validate=True), dtype="<f4")
            if row["count"] < 2 or not 0 <= row["selected"] < row["count"] or len(row["context"]) != STATE_WIDTH:
                raise ValueError("Invalid candidate selection")
            packets.append(packet.reshape(row["count"], EMBEDDING + 1))
            rows.append(row)
        rewards.extend(returns([r["owner"] for r in game["rows"]], match["result"]["winner"]))

    counts = np.array([r["count"] for r in rows])
    offsets = np.r_[0, counts.cumsum()]
    packet = torch.from_numpy(np.vstack(packets)).double()
    old = packet[:, 0]
    features = encode_forecasts(packet[:, 1:], head)
    states = torch.tensor([r["context"] for r in rows], dtype=torch.float64)
    features = torch.cat([states.repeat_interleave(torch.from_numpy(counts), dim=0), features], 1)
    selected = np.array([r["selected"] for r in rows])
    logged = np.array([r["oldLogProbability"] for r in rows])
    logits = old.numpy() / plan["temperature"]
    logz = np.logaddexp.reduceat(logits, offsets[:-1])
    observed = logits[offsets[:-1] + selected] - logz
    if (not np.isfinite(logged).all() or not torch.isfinite(features).all() or not torch.isfinite(old).all()
            or np.max(abs(observed - logged)) > LOG_TOLERANCE):
        raise ValueError("Non-finite data or behavior log probability mismatch")

    return Shard(rows, features, old, offsets, torch.tensor(rewards, dtype=torch.float64),
                 torch.from_numpy(logged), torch.from_numpy(selected))


class Rollouts:
    def __init__(self, root):
        self.root = root
        self.directory = root / "train"
        self.plan = read(root / "train.json")
        manifest = read(self.directory / "manifest.json")
        self.blocks = manifest["results"]
        self.temperature = self.plan["temperature"]
        self.sha = manifest["plan"]
        if (self.plan["split"] != "train" or sha((root / "train.json").read_bytes()) != self.sha
                or self.plan["inputs"] != sha((root / "inputs.json").read_bytes())
                or manifest["count"] != len(self.plan["schedule"]) * 2
                or manifest["count"] != sum(m["games"] for m in self.blocks)):
            raise ValueError("Incomplete training manifest")
        inputs = read(root / "inputs.json")
        for name in ["models/episodes.npz", "forecast.json"]:
            if sha((root / name).read_bytes()) != inputs[name]:
                raise ValueError(f"Changed {name}")
        with np.load(root / "models/episodes.npz", allow_pickle=False) as params:
            self.head = {k: torch.from_numpy(params[k]) for k in params.files}
        if not all(v.tolist() == read(root / "forecast.json")[k] for k, v in self.head.items()):
            raise ValueError("Different TS and Python forecast parameters")

    def get(self, i):
        entry = self.blocks[i]
        expected = f"{i:04}.json.gz"
        if entry["file"] != expected or entry["batch"] != i or entry["plan"] != self.sha:
            raise ValueError("Mixed or out-of-order shard")
        raw = (self.directory / expected).read_bytes()
        if sha(raw) != entry["sha"]:
            raise ValueError("Changed training shard")
        games = json.loads(gzip.decompress(raw))
        first = i * self.plan["shard"]
        if len(games) != entry["games"] or len(games) != min(self.plan["shard"], 2*len(self.plan["schedule"])-first):
            raise ValueError("Partial training shard")

        return load_shard(games, self.plan, first, self.head)

    def statistics(self):
        total = torch.zeros(INPUTS, dtype=torch.float64)
        second = torch.zeros_like(total)
        groups, cells, rewards = Counter(), Counter(), Counter()
        decisions = candidates = sampled = 0
        for i in range(len(self.blocks)):
            batch = self.get(i)
            groups.update(k[-1] for k in set(map(game_cell, batch.rows)))
            cells.update(r["cell"] for r in batch.rows)
            sampled += sum(r["sampled"] for r in batch.rows)
            rewards.update(batch.reward.int().tolist())
            counts = torch.from_numpy(np.diff(batch.offsets))
            # Every decision contributes equally, irrespective of how many slots it exposes.
            w = (1. / counts.double()).repeat_interleave(counts)
            total += w @ batch.inputs
            second += w @ batch.inputs.square()
            decisions += len(counts)
            candidates += len(w)
        if not self.plan["smoke"] and len(cells) != STRATA:
            raise ValueError("Missing deck, phase or starting-side strata")
        mean = total / decisions
        scale = (second / decisions - mean.square()).clamp_min(0).sqrt().clamp_min(MIN_STD)
        summary = dict(decisions=decisions, candidates=candidates, cells=cells, gamesPerCell=groups,
                       sampled=sampled, decisionRewards=rewards, trainSha=self.sha)

        return mean, scale.reciprocal(), summary

    def balanced(self, i, groups, mean, inverse):
        batch = self.get(i)
        batch.inputs = ((batch.inputs - mean) * inverse).clamp(-CLIP_INPUT, CLIP_INPUT)
        # Use E33's equal family/phase/seat weighting. A fixture is never split over shards.
        w = weights(batch.rows, groups, len(self.blocks))

        return batch, torch.from_numpy(w)
