"""Imitate a logged decision by scoring its legal candidates together on CPU."""

import argparse
import hashlib
import json
import tempfile
import time
from dataclasses import dataclass
from pathlib import Path

# train configures single-threaded BLAS before importing NumPy.
from train import OUTPUT_ROOT, REPORT, export_model, save_json

import numpy as np

from network import Adam, ModelSpec, PATIENCE, SEED, initialize
from pooling import INDEPENDENT, POOLING, add_context, context_export, gradients, predict
from samples import CLIP, TEST, TRAIN, VALIDATION, column_scaler

ORIGINAL_VERSION = 1
STATIC_VERSION = 2
DYNAMIC_VERSION = 3
AURA_VERSION = 4
TURN_DAMAGE_VERSION = 5
MANA_VERSION = 6
TARGET_BRANCH_VERSION = 7
ENTRY_VERSION = 8
OUTCOME_VERSION = 9
COUNT_VERSION = 10
POLICY_VERSION = COUNT_VERSION
CONTEXT_VERSIONS = (DYNAMIC_VERSION, AURA_VERSION, TURN_DAMAGE_VERSION, MANA_VERSION, TARGET_BRANCH_VERSION,
                    ENTRY_VERSION, OUTCOME_VERSION, COUNT_VERSION)
POLICY = ModelSpec("policy", (32, 16), 0.002)
WIDTHS = (32, 64, 128)
EPOCHS = 10
BATCH_DECISIONS = 512
FIRST = "first"
BEST = "best"


@dataclass
class Decisions:
    x: np.ndarray
    counts: np.ndarray
    selected: np.ndarray
    starts: np.ndarray
    weights: np.ndarray
    groups: np.ndarray | None = None


def load(folder, manifest, split, seen, games, report):
    summary = manifest["splits"][split]
    width = len(manifest["columns"])
    binary = folder / (split + ".bin")
    index = folder / (split + ".jsonl")
    if binary.stat().st_size != width * summary["candidates"]:
        raise ValueError(f"{binary}: incomplete candidate data")
    x = np.fromfile(binary, dtype=np.int8).reshape(-1, width)
    seeds = set()
    counts, selected, weights, groups = [], [], [], []
    with index.open(encoding="utf-8") as stream:
        for line in stream:
            row = json.loads(line)
            if row["seed"] in seen or row["hash"] in games or not row["labels"]:
                raise ValueError(f"{index}: shared seed, duplicate or empty game")
            seeds.add(row["seed"])
            games.add(row["hash"])
            for size, target, *metadata in row["labels"]:
                if not isinstance(size, int) or not isinstance(target, int) or size < 2 or not 0 <= target < size:
                    raise ValueError(f"{index}: invalid action group")
                counts.append(size)
                selected.append(target)
                weights.append(1 / len(row["labels"]))
                if len(metadata) >= 4:
                    ids = metadata[3]
                    if len(ids) != size or any(not isinstance(g, int) or not 0 <= g < size for g in ids):
                        raise ValueError(f"{index}: invalid source group")
                    groups.extend(ids)

    if len(counts) != summary["decisions"] or sum(counts) != len(x) or not np.isclose(sum(weights), summary["games"]):
        raise ValueError(f"{index}: inconsistent labels and candidates")
    seen.update(seeds)
    counts = np.asarray(counts, dtype=np.int64)
    weights = np.asarray(weights, dtype=np.float32) * (len(counts) / summary["games"])
    report["dataHashes"][split] = {
        "candidates": hashlib.sha256(x).hexdigest(), "labels": hashlib.sha256(index.read_bytes()).hexdigest(),
    }
    if groups and len(groups) != len(x):
        raise ValueError("Incomplete source groups")
    return Decisions(x, counts, np.asarray(selected), np.cumsum(counts) - counts, weights,
                     np.array(groups, dtype=np.int32) if groups else None)


def ranges(counts):
    return np.cumsum(counts) - counts


def batch_data(data, batch, scaler, include_groups=False):
    counts = data.counts[batch]
    starts = ranges(counts)
    indices = np.arange(counts.sum()) + np.repeat(data.starts[batch] - starts, counts)
    x = data.x[indices].astype(np.float32)
    mean, inverse = scaler
    x -= mean
    x *= inverse
    np.clip(x, -CLIP, CLIP, out=x)
    items = x, counts, starts, data.selected[batch] + starts
    if include_groups:
        return (*items, data.groups[indices] if data.groups is not None else None)
    return items


def grouped_loss(logits, counts, starts, correct):
    """One softmax per decision, regardless of the number of legal moves."""
    best = np.maximum.reduceat(logits, starts)
    centered = logits - np.repeat(best, counts)
    exp = np.exp(centered)
    totals = np.add.reduceat(exp, starts)
    losses = np.log(totals) - centered[correct]
    delta = exp / np.repeat(totals, counts)
    delta[correct] -= 1
    return losses, delta


def first_maximum(x, logits, counts, starts):
    """Resolve duplicate input rows in engine order as single-candidate inference does."""
    indices = np.arange(len(logits))
    maxima = np.repeat(np.maximum.reduceat(logits, starts), counts)
    winners = np.minimum.reduceat(np.where(logits == maxima, indices, len(logits)), starts)
    # BLAS may round identical rows differently across vectorized and remainder blocks.
    equal_input = np.all(x == x[np.repeat(winners, counts)], axis=1)
    return np.minimum.reduceat(np.where(equal_input, indices, len(logits)), starts)


def evaluate(params, data, scaler, method=INDEPENDENT):
    indices = np.arange(len(data.counts))
    losses, hits = [], []
    for pos in range(0, len(indices), BATCH_DECISIONS):
        batch = indices[pos:pos + BATCH_DECISIONS]
        x, counts, starts, correct, groups = batch_data(data, batch, scaler, True)
        _, logits = predict(params, x, counts, starts, groups, method)
        loss, _ = grouped_loss(logits, counts, starts, correct)
        hits.append(first_maximum(x, logits, counts, starts) == correct)
        losses.append(loss)
    matches = np.concatenate(hits)
    return {
        "loss": float(np.average(np.concatenate(losses), weights=data.weights)),
        "agreement": float(np.average(matches, weights=data.weights)),
        "uniform": float(np.average(1 / data.counts, weights=data.weights)),
        "correct": int(matches.sum()), "decisions": len(matches),
    }


def train_policy(folder, parent=OUTPUT_ROOT, epochs=EPOCHS, width=POLICY.hidden[0], method=INDEPENDENT, seed=SEED):
    started = time.perf_counter()
    manifest = json.loads((folder / "manifest.json").read_text(encoding="utf-8"))
    if manifest["version"] not in (ORIGINAL_VERSION, STATIC_VERSION, *CONTEXT_VERSIONS) or epochs < 1 or len(set(manifest["columns"])) != len(manifest["columns"]):
        raise ValueError("Invalid policy schema or epoch count")
    if width not in WIDTHS:
        raise ValueError("Invalid policy width")
    spec = ModelSpec(POLICY.name, (width, width // 2), POLICY.rate)

    parent.mkdir(parents=True, exist_ok=True)
    out = Path(tempfile.mkdtemp(prefix="policy-", dir=parent))
    print("Policy directory:", out, flush=True)
    report = {"dataset": str(folder), "splits": manifest["splits"], "dataHashes": {}, "seed": seed,
              "rate": spec.rate, "batch": BATCH_DECISIONS, "hidden": spec.hidden, "validation": [],
              "maxEpochs": epochs, "featureVersion": manifest["version"], "pooling": method}
    seen, games = set(), set()
    training = load(folder, manifest, TRAIN, seen, games, report)
    validation = load(folder, manifest, VALIDATION, seen, games, report)
    if method != INDEPENDENT and (manifest["version"] not in CONTEXT_VERSIONS or training.groups is None or validation.groups is None):
        raise ValueError("Context models require a dataset with source groups")
    scaler = column_scaler(training.x, np.repeat(training.weights / training.counts, training.counts))
    rng = np.random.default_rng(seed)
    params = initialize(training.x.shape[1], spec, rng)
    add_context(params, method, seed + 1)
    optimizer = Adam(params, spec.rate)
    best_loss = float("inf")
    snapshots = {}
    for epoch in range(1, epochs + 1):
        order = rng.permutation(len(training.counts))
        for pos in range(0, len(order), BATCH_DECISIONS):
            batch = order[pos:pos + BATCH_DECISIONS]
            x, counts, starts, correct, groups = batch_data(training, batch, scaler, True)
            activations, logits = predict(params, x, counts, starts, groups, method)
            _, delta = grouped_loss(logits, counts, starts, correct)
            delta *= np.repeat(training.weights[batch] / len(batch), counts)
            optimizer.update(params, gradients(params, activations, delta[:, None], method))
        scores = evaluate(params, validation, scaler, method)
        if not np.isfinite(scores["loss"]):
            raise FloatingPointError("Non-finite validation loss")
        print(f"Epoch {epoch} validation {scores['loss']:.5f} agreement {scores['agreement']:.2%}", flush=True)
        report["validation"].append(scores)
        if epoch == 1:
            snapshots[FIRST] = [v.copy() for v in params]
        if scores["loss"] < best_loss:
            best_loss = scores["loss"]
            report["bestEpoch"] = epoch
            snapshots[BEST] = [v.copy() for v in params]
        if epoch - report["bestEpoch"] >= PATIENCE:
            break

    del training, validation
    test = load(folder, manifest, TEST, seen, games, report)
    report["models"] = {}
    schema = {"featureVersion": manifest["version"], "columns": manifest["columns"]}
    for name, values in snapshots.items():
        scores = evaluate(values, test, scaler, method)
        scores["includingMisses"] = scores["correct"] / (scores["decisions"] + manifest["splits"][TEST]["missing"])
        dense, context = context_export(values, method)
        digest = export_model(out / (name + ".json"), schema, scaler, dense, None, output_activation="linear", context=context)
        report["models"][name] = {"test": scores, "sha256": digest}
        print(name, scores, flush=True)
    report["elapsedSeconds"] = time.perf_counter() - started
    save_json(out / REPORT, report)
    return out


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("dataset", type=Path)
    parser.add_argument("--epochs", type=int, default=EPOCHS)
    parser.add_argument("--width", type=int, choices=WIDTHS, default=POLICY.hidden[0])
    parser.add_argument("--pool", choices=POOLING, default=INDEPENDENT)
    parser.add_argument("--seed", type=int, default=SEED)
    args = parser.parse_args()
    train_policy(args.dataset, epochs=args.epochs, width=args.width, method=args.pool, seed=args.seed)
