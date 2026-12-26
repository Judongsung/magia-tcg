"""Prepare separate E13 observations. Compare independently computed E12-C inputs before training."""
import argparse
from collections import Counter
import gzip
from itertools import batched
import json
from pathlib import Path
import time

import numpy as np
import torch

from b_sources import ARCHIVE, BASE, SHARDS, digest, read, require
from cache import MICRO, save
from fit import Dataset
from model import Encoder
from stage_a import TOLERANCE
from store import rules

A_HASH = "91d9058953856d19f9a923e36f755561b2bafec3cbb5d94b9bc97a177ece9b92"
FEATURES = ("regions", "actions", "context", "scores")


def trained_columns(entities, width):
    """Mirror trainedEntities in sampling.ts. Retain every candidate, audit unseen paths."""
    names = entities.get("untrainedColumns", [])
    unknown = set()
    kept = []
    for token, fields in entities["state"]:
        pairs = list(zip(fields[::2], fields[1::2], strict=True))
        values = []
        for key, value in pairs:
            require(type(key) is int and key >= 0 and np.isfinite(value) and value != 0, "Invalid sparse field")
            if key < width:
                values.extend([key, value])
            else:
                require(key-width < len(names) and names[key-width], "Unidentified state column")
                unknown.add(names[key-width])
        if values:
            kept.append([token, values])
    entities["state"] = kept

    return sorted(unknown)


def build(run, base, shard):
    started = time.monotonic()
    record = read(run / "source.json")
    source = run / f"source-{shard}.jsonl"
    replay = run / f"replay-{shard}.jsonl.gz"
    require(digest(base) == BASE and record["archive"] == ARCHIVE and digest(source) == record["files"][source.name],
            "Wrong E13 collection or base")
    model = Encoder(base)
    width = len(read(base)["context"]["entities"]["observation"]["columns"])
    unseen = Counter()
    errors = {key: 0. for key in FEATURES}
    blocks = {key: [] for key in FEATURES}
    metadata = []
    with gzip.open(replay, "rb") as f:
        for batch in batched(map(json.loads, f), MICRO):
            for row in batch:
                row["unknown"] = trained_columns(row["entities"], width)
                unseen.update(row["unknown"])
            for row, inputs in zip(batch, model.encode(batch), strict=True):
                for key, tensor in zip(FEATURES, inputs, strict=True):
                    ref = torch.tensor(row[key], dtype=torch.float32)
                    require(ref.shape == tensor.shape and torch.isfinite(tensor).all() and torch.isfinite(ref).all(),
                            f"Invalid {key}")
                    errors[key] = max(errors[key], float((tensor-ref).abs().max()))
                    blocks[key].append(tensor.numpy().copy())
                metadata.append({k: row[k] for k in ("seed", "matchId", "step", "owner", "startingPlayer",
                                                      "split", "stateHash", "records", "moves", "unknown")})
    print(shard, len(metadata), errors, flush=True)
    require(max(errors.values()) < TOLERANCE, "Encoder mismatch")
    data = run / f"features-{shard}.npz"
    meta = run / f"decisions-{shard}.json"
    with data.open("xb") as handle:
        np.savez(handle, **{k: np.concatenate(v) if k in ("scores", "actions") else np.stack(v)
                            for k, v in blocks.items()})
    save(meta, metadata)
    paths = [source, replay, data, meta, run / "source.json"]
    manifest = dict(files={p.name: digest(p) for p in paths}, errors=errors, base=BASE, rules=rules(),
                    count=len(metadata), unseen=unseen, seconds=time.monotonic()-started)
    save(run / f"e13-{shard}.json", manifest)
    print(shard, "seconds", round(manifest["seconds"], 2))


def load(run):
    signature = rules()
    data = {k: [] for k in FEATURES}
    labels = []
    for i in range(SHARDS):
        info = read(run / f"e13-{i}.json")
        require(info["base"] == BASE and signature == info["rules"] and max(info["errors"].values()) < TOLERANCE,
                "Wrong frozen inputs")
        for name, checksum in info["files"].items():
            require(digest(run / name) == checksum, f"Damaged {name}")
        labels.extend(read(run / f"decisions-{i}.json"))
        with np.load(run / f"features-{i}.npz", allow_pickle=False) as values:
            for k in data:
                data[k].append(values[k])
    require(len(labels) == len({(r["seed"], r["step"]) for r in labels}) == 21052, "Decision count")
    require(len({p["id"] for r in labels for p in r["records"]}) == 21096, "Pair count")
    groups = {split: {r["seed"] for r in labels if r["split"] == split} for split in ("train", "validation")}
    require(len(groups["train"]) == 2463 and len(groups["validation"]) == 223 and
            groups["train"].isdisjoint(groups["validation"]), "Split leak")
    tensors = {k: torch.from_numpy(np.concatenate(v)) for k,v in data.items()}
    require(len(labels) == len(tensors["regions"]) == len(tensors["context"]) and
            sum(len(r["moves"]) for r in labels) == len(tensors["actions"]) == len(tensors["scores"]), "Lengths")

    return labels, tensors


class Positions(Dataset):
    """Reuse only the variable-length candidate gather, never an imitation-training record."""
    def __init__(self, labels, tensors, split):
        self.rows = [r for r in labels if r["split"] == split]
        mask = torch.tensor([r["split"] == split for r in labels])
        counts = torch.tensor([len(r["moves"]) for r in labels])
        arm_mask = mask.repeat_interleave(counts)
        self.size = len(self.rows)
        self.counts = counts[mask]
        self.starts = self.counts.cumsum(0) - self.counts
        self.regions, self.context = tensors["regions"][mask], tensors["context"][mask]
        self.actions, self.scores = tensors["actions"][arm_mask], tensors["scores"][arm_mask]


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("run", type=Path)
    parser.add_argument("base", type=Path)
    parser.add_argument("shard", type=int, choices=range(SHARDS))
    args = parser.parse_args()
    build(args.run, args.base, args.shard)
