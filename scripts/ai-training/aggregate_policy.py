"""Compare continued imitation with teacher labels from the student's own games."""

import argparse
import json
import tempfile
from pathlib import Path

from train import OUTPUT_ROOT, REPORT, export_model, save_json
from network import Adam
from policy_data import parameters, read_model
from pooling import INDEPENDENT, context_export, gradients, predict
from refine_policy import CHECK_INTERVAL, PATIENCE, RATE, SELECTION_SEED
from samples import CLIP, TEST, TRAIN, VALIDATION
from train_policy import BEST, BATCH_DECISIONS, CONTEXT_VERSIONS, batch_data, evaluate, grouped_loss, load, ranges

import numpy as np

STEPS = 2400
EXTRA_BATCH = BATCH_DECISIONS // 4
BASE_BATCH = BATCH_DECISIONS - EXTRA_BATCH
EXTRA_SHARE = EXTRA_BATCH / BATCH_DECISIONS
MANIFEST = "manifest.json"


def aggregate_batch(base, extra, scaler, rng):
    left = rng.integers(len(base.counts), size=BASE_BATCH)
    # Draw the same quantiles in both arms, even when their dataset sizes differ.
    right = (rng.random(EXTRA_BATCH) * len(extra.counts)).astype(int)
    x, n, _, labels, groups = batch_data(base, left, scaler, True)
    y, m, _, more_labels, more_groups = batch_data(extra, right, scaler, True)
    # load() normalizes the per-game weights in each dataset to a mean of one.
    weights = np.concatenate((base.weights[left], extra.weights[right]))
    counts = np.concatenate((n, m))
    correct = np.concatenate((labels, more_labels + len(x)))

    return np.vstack((x, y)), counts, correct, np.concatenate((groups, more_groups)), weights


def train_variant(model, data, control, steps, report, output):
    base, validation, student, check, test = data
    method = model.get("context", {}).get("method", INDEPENDENT)
    scaler = tuple(np.asarray(model[key], dtype=np.float32) for key in ("mean", "inverseStd"))
    params = parameters(model)
    optimizer = Adam(params, RATE)
    rng = np.random.default_rng(report["seed"])
    best = float("inf")
    report = dict(report, control=control, validation=[])
    for step in range(steps + 1):
        if step:
            batch = aggregate_batch(base, base if control else student, scaler, rng)
            x, counts, correct, groups, weights = batch
            starts = ranges(counts)
            cache, logits = predict(params, x, counts, starts, groups, method)
            _, delta = grouped_loss(logits, counts, starts, correct)
            delta *= np.repeat(weights / BATCH_DECISIONS, counts)
            optimizer.update(params, gradients(params, cache, delta[:, None], method))
        if step % CHECK_INTERVAL:
            continue
        original = evaluate(params, validation, scaler, method)
        own = evaluate(params, check, scaler, method)
        loss = (1 - EXTRA_SHARE) * original["loss"] + EXTRA_SHARE * own["loss"]
        if not np.isfinite(loss):
            raise ValueError("Non-finite trajectory validation loss")
        report["validation"].append(dict(step=step, loss=loss, original=original, student=own))
        print(f"Step {step} validation {loss:.5f}", flush=True)
        if loss < best:
            best = loss
            snapshot = [p.copy() for p in params]
            report["bestStep"] = step
        if step - report["bestStep"] >= PATIENCE * CHECK_INTERVAL:
            break

    report["test"] = evaluate(snapshot, test, scaler, method)
    folder = Path(tempfile.mkdtemp(prefix="teacher-" if control else "dagger-", dir=output))
    dense, context = context_export(snapshot, method)
    report["sha256"] = export_model(folder / (BEST + ".json"), model, scaler, dense, None,
                                    output_activation="linear", context=context)
    save_json(folder / REPORT, report)
    print(folder, report["bestStep"], report["test"], flush=True)

    return folder


def aggregate(directory, steps=STEPS, output=OUTPUT_ROOT, *, seed=SELECTION_SEED):
    if type(seed) is not int or seed < 0:
        raise ValueError("Batch seed must be a non-negative integer")
    if steps <= 0 or steps % CHECK_INTERVAL:
        raise ValueError(f"Steps must be a positive multiple of {CHECK_INTERVAL}")
    extra = json.loads((directory / MANIFEST).read_text(encoding="utf-8"))
    source = Path(extra["source"])
    base = json.loads((source / MANIFEST).read_text(encoding="utf-8"))
    model, digest = read_model(extra["checkpoint"], extra["sha256"])
    if (model["featureVersion"] not in CONTEXT_VERSIONS or model["clip"] != CLIP
            or any(m["columns"] != model["columns"] or m["version"] != model["featureVersion"] for m in (extra, base))
            or extra["limit"] != base["limit"] or set(extra["splits"]) != {TRAIN, VALIDATION}):
        raise ValueError("Incompatible trajectory data")

    original, student = {"dataHashes": {}}, {"dataHashes": {}}
    seeds, games = set(), set()
    data = (
        load(source, base, TRAIN, seeds, games, original),
        load(source, base, VALIDATION, seeds, games, original),
        load(directory, extra, TRAIN, seeds, games, student),
        load(directory, extra, VALIDATION, seeds, games, student),
        load(source, base, TEST, seeds, games, original),
    )
    if any(d.groups is None for d in data):
        raise ValueError("Missing candidate groups")
    report = dict(student=str(directory), original=str(source), checkpoint=extra["checkpoint"],
                  sha256Parent=digest, main=original, new=student, seed=seed,
                  batch=BATCH_DECISIONS, extraBatch=EXTRA_BATCH, rate=RATE, steps=steps, patience=PATIENCE)
    output.mkdir(parents=True, exist_ok=True)

    return [train_variant(model, data, control, steps, report, output) for control in (True, False)]


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    parser.add_argument("--steps", type=int, default=STEPS)
    parser.add_argument("--seed", type=int, default=SELECTION_SEED, help="Minibatch seed shared by both training arms")
    args = parser.parse_args()
    aggregate(args.directory, args.steps, seed=args.seed)
