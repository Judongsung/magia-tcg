"""Fit input scales on training games, then store just the centered action and shared state."""
from dataclasses import dataclass
import hashlib
import json
from pathlib import Path

import numpy as np

from optimizer import checksum
from preference import head
from .encode import COMPLETE, SOURCE, VERSION, save_json

FEATURES = "centered.npy"
INDEX = "games.npz"
MANIFEST = "manifest.json"
SELECTION = "dae-training-seeds-v1"
EPSILON = 1e-8


@dataclass
class Archive:
    folder: Path
    source: dict
    markers: list
    digest: str

    def blocks(self, verify=False):
        for marker in self.markers:
            path = self.folder / f"block-{marker['offset']}.npz"
            if verify and checksum(path) != marker["digest"]:
                raise ValueError(f"Corrupt DAE block {path}")
            with np.load(path) as data:
                yield {k: data[k] for k in data.files}


def archive(folder, pilot=False):
    source = json.loads((folder / SOURCE).read_bytes())
    path = folder / ("pilot.json" if pilot else COMPLETE)
    report = json.loads(path.read_bytes())
    if (source["version"] != VERSION or report["source"] != checksum(folder / SOURCE)
            or report["count"] > source["count"] or (not pilot and report["count"] != source["count"])):
        raise ValueError("Incomplete DAE archive")
    used, offset = set(), 0
    for m in report["markers"]:
        if (m["source"] != report["source"] or m["offset"] != offset or len(m["seeds"]) * 2 != m["count"]
                or set(m["seeds"]) & used):
            raise ValueError(f"Misaligned DAE marker at {offset}")
        used.update(m["seeds"])
        offset += m["count"]
    if offset != report["count"] or offset != 2 * len(used):
        raise ValueError("Duplicate or missing DAE fixture")

    return Archive(folder, source, report["markers"], checksum(path))


def feature_digest(folder):
    with (folder / FEATURES).open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


class Moments:
    """Merge weighted moments without materializing all candidate vectors at once."""
    def __init__(self):
        self.mass = self.mean = self.m2 = 0.

    def add(self, x, weights):
        mass = weights.sum(dtype=np.float64)
        if not mass:
            return
        mean = weights @ x / mass
        gap = mean - self.mean
        self.m2 += weights @ np.square(x - mean) + gap**2 * self.mass * mass / (self.mass + mass)
        self.mass += mass
        self.mean += gap * mass / self.mass

    def scale(self):
        if not self.mass:
            raise ValueError("No training games for DAE normalization")
        std = np.sqrt(self.m2 / self.mass)
        inverse = np.where(std > EPSILON, 1 / np.maximum(std, head.MIN_STD), 0.)

        return self.mean.astype(np.float32), inverse.astype(np.float32)


def scalers(blocks, raw):
    action, state = Moments(), Moments()
    for b in blocks:
        sizes, lengths = b["sizes"], b["lengths"]
        # Each game has unit mass and each decision divides it among its candidates.
        weight = np.repeat(b["train"] / sizes, sizes)
        action.add(b["arms"], np.repeat(weight / lengths, lengths))
        state.add(b["shared"], weight)
    mean, inverse = action.scale()
    inverse[:raw] = np.minimum(inverse[:raw], 1.)

    return [(mean, inverse), state.scale()]


def probabilities(scores, lengths, temperature):
    if temperature <= 0 or not np.isfinite(temperature) or np.any(lengths < 2) or lengths.sum() != len(scores):
        raise ValueError("Invalid DAE sampling distribution")
    starts = lengths.cumsum() - lengths
    weights = np.exp((scores - np.repeat(np.maximum.reduceat(scores, starts), lengths)) / temperature)
    p = weights / np.repeat(np.add.reduceat(weights, starts), lengths)

    return starts, p


def center(block, scaling, temperature):
    lengths, selected = block["lengths"], block["selected"]
    if np.any(selected < 0) or np.any(selected >= lengths):
        raise ValueError("Invalid selected index")
    starts, p = probabilities(block["scores"], lengths, temperature)
    x = head.transform(block["arms"], scaling[0])
    # Clip first. On these fixed inputs the correction is linear in the action features.
    expected = np.add.reduceat(x * p.astype(np.float32)[:, None], starts, axis=0)
    state = head.transform(block["shared"], scaling[1])

    return np.column_stack((x[starts + selected] - expected, state))


def write_dataset(cache, output):
    if output.exists():
        raise ValueError("Use a new directory for the normalized DAE inputs")
    raw = cache.source["rawWidth"]
    scaling = scalers(cache.blocks(verify=True), raw)
    count = sum(m["decisions"] for m in cache.markers)
    width = sum(len(mean) for mean, _ in scaling)
    output.mkdir(parents=True)
    features = np.lib.format.open_memmap(output / FEATURES, "w+", np.float32, (count, width))
    columns = {k: [] for k in ("sizes", "seeds", "train", "winners", "first", "owner")}
    offset = 0
    for block, marker in zip(cache.blocks(), cache.markers, strict=True):
        if (block["seeds"][::2].tolist() != marker["seeds"]
                or not np.array_equal(block["seeds"][::2], block["seeds"][1::2])
                or not np.array_equal(block["train"][::2], block["train"][1::2])
                or block["sizes"].sum() != len(block["owner"])):
            raise ValueError("Inconsistent DAE pairs or decision boundaries")
        chunk = center(block, scaling, cache.source["temperature"])
        if len(chunk) != marker["decisions"] or not np.isfinite(chunk).all():
            raise ValueError("Invalid centered DAE features")
        features[offset:offset+len(chunk)] = chunk
        offset += len(chunk)
        for key in columns:
            columns[key].append(block[key])
    features.flush()
    np.savez(output / INDEX, **{k: np.concatenate(parts) for k, parts in columns.items()},
             am=scaling[0][0], ai=scaling[0][1], sm=scaling[1][0], si=scaling[1][1])
    save_json(output / MANIFEST, dict(archive=cache.digest, features=feature_digest(output),
                                     index=checksum(output / INDEX), count=count, width=width))


def load_dataset(cache, folder):
    manifest = json.loads((folder / MANIFEST).read_bytes())
    if (manifest["archive"] != cache.digest or manifest["index"] != checksum(folder / INDEX)
            or manifest["features"] != feature_digest(folder)):
        raise ValueError("DAE input checksum or source mismatch")
    features = np.load(folder / FEATURES, mmap_mode="r")
    with np.load(folder / INDEX) as data:
        index = {k: data[k] for k in data.files}
    if sum(index["sizes"]) != len(features) or not index["train"].any() or index["train"].all():
        raise ValueError("Need complete and separate training and validation games")
    scaling = [(index["am"], index["ai"]), (index["sm"], index["si"])]
    index["starts"] = index["sizes"].cumsum() - index["sizes"]

    return features, index, scaling


def training_indices(index, digest, selection=None):
    if selection is None:
        return np.flatnonzero(index["train"])

    spec = json.loads(selection.read_bytes())
    seeds = spec.get("seeds")
    if (spec.get("format") != SELECTION or spec.get("archive") != digest
            or not isinstance(seeds, list) or not seeds or not all(type(s) is int for s in seeds)
            or len(set(seeds)) != len(seeds)):
        raise ValueError("Invalid training selection or wrong DAE archive")
    selected = np.flatnonzero(np.isin(index["seeds"], seeds))
    starts = {(int(index["seeds"][i]), int(index["first"][i])) for i in selected}
    if (not index["train"][selected].all() or len(starts) != len(selected)
            or starts != {(s, seat) for s in seeds for seat in (0, 1)}):
        raise ValueError("Selection must contain only complete training pairs")

    return selected
