"""Read verified replay positions without retaining Python objects for each row."""

import hashlib
import json
from dataclasses import dataclass
from pathlib import Path

import numpy as np

TRAIN = "train"
VALIDATION = "validation"
TEST = "test"
SPLITS = (TRAIN, VALIDATION, TEST)
BLOCK_SIZE = 4096
CLIP = 8.0
MIN_STD = 0.05
TURN_FEATURE_VERSION = 2


@dataclass
class Samples:
    x: np.ndarray
    y: np.ndarray
    weights: np.ndarray
    turns: np.ndarray
    seeds: set[int]
    digest: str
    heuristic: np.ndarray | None = None
    offset: np.ndarray | None = None


def read_manifest(folder: Path) -> dict:
    manifest = json.loads((folder / "manifest.json").read_text(encoding="utf-8"))
    columns = manifest["columns"]
    if manifest["featureVersion"] not in (1, TURN_FEATURE_VERSION):
        raise ValueError("Unsupported feature version")
    if not columns or len(set(columns)) != len(columns) or len(columns) != manifest["dimension"]:
        raise ValueError("Invalid feature columns")
    if manifest["rejected"] or any(manifest["splits"][name]["games"] < 1 for name in SPLITS):
        raise ValueError("Training requires a verified dataset with three nonempty splits")
    return manifest


def load_split(folder: Path, manifest: dict, name: str, previous_seeds: set[int]) -> Samples:
    summary = manifest["splits"][name]
    size = summary["rows"]
    width = manifest["dimension"]
    x = np.empty((size, width), dtype=np.float32)
    y = np.empty(size, dtype=np.float32)
    weights = np.empty(size, dtype=np.float32)
    turns = np.empty(size, dtype=np.int32)
    heuristic = np.empty(size, dtype=np.float32) if manifest["featureVersion"] == TURN_FEATURE_VERSION else None
    seeds = set()
    totals = {}
    digest = hashlib.sha256()
    path = folder / (name + ".jsonl")
    count = 0
    with path.open("rb") as stream:
        for index, line in enumerate(stream):
            digest.update(line)
            row = json.loads(line)
            if index >= size or len(row["features"]) != width:
                raise ValueError(f"{path}:{index + 1}: unexpected dataset shape")
            seed = row["seed"]
            if seed in previous_seeds:
                raise ValueError(f"{path}:{index + 1}: shared seed {seed}")
            seeds.add(seed)
            game = (row["source"], row["matchId"])
            weight = row["weight"]
            if not 0 < weight <= 1 or row["label"] not in (0, 0.5, 1):
                raise ValueError(f"{path}:{index + 1}: invalid weight or outcome")
            totals[game] = totals.get(game, 0.0) + weight
            x[index] = row["features"]
            y[index] = row["label"]
            weights[index] = weight
            turns[index] = row["turn"]
            if heuristic is not None:
                heuristic[index] = row["heuristic"]
            count += 1

    if count != size or len(totals) != summary["games"] or any(abs(w - 1) > 1e-6 for w in totals.values()):
        raise ValueError(f"{path}: incomplete games or incorrect game weights")
    for start in range(0, size, BLOCK_SIZE):
        if not np.isfinite(x[start:start + BLOCK_SIZE]).all():
            raise ValueError(f"{path}: non-finite feature")
    # Mean weight one keeps the gradient scale independent of game length.
    weights *= size / len(totals)
    if heuristic is not None and not np.isfinite(heuristic).all():
        raise ValueError(f"{path}: non-finite heuristic")
    return Samples(x, y, weights, turns, seeds, digest.hexdigest(), heuristic)


def fit_scaler(train: Samples) -> tuple[np.ndarray, np.ndarray]:
    """Fit on train only. Unobserved features stay inactive at inference time."""
    return column_scaler(train.x, train.weights)


def column_scaler(x, weights):
    total = weights.sum(dtype=np.float64)
    mean = np.zeros(x.shape[1], dtype=np.float64)
    variance = np.zeros_like(mean)
    for start in range(0, len(x), BLOCK_SIZE):
        block = slice(start, start + BLOCK_SIZE)
        mean += weights[block].astype(np.float64) @ x[block]
    mean /= total
    for start in range(0, len(x), BLOCK_SIZE):
        block = slice(start, start + BLOCK_SIZE)
        variance += weights[block].astype(np.float64) @ np.square(x[block] - mean)
    std = np.sqrt(variance / total)
    inverse = np.where(std > 1e-8, 1 / np.maximum(std, MIN_STD), 0)
    return mean.astype(np.float32), inverse.astype(np.float32)


def normalize(data: Samples, mean: np.ndarray, inverse: np.ndarray) -> None:
    data.x -= mean
    data.x *= inverse
    np.clip(data.x, -CLIP, CLIP, out=data.x)
