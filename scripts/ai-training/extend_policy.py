"""Fit appended policy inputs while preserving the parent when those inputs are zero."""

import argparse
import json
from pathlib import Path
import tempfile

from train import OUTPUT_ROOT, REPORT, export_model, save_json
from network import Adam, PATIENCE, SEED
from policy_data import parameters, read_model
from pooling import INDEPENDENT, context_export, gradients, predict
from samples import CLIP, TRAIN, VALIDATION, TEST
from train_policy import (BEST, BATCH_DECISIONS, ENTRY_VERSION, MANA_VERSION, TARGET_BRANCH_VERSION, TURN_DAMAGE_VERSION,
                          Decisions, batch_data, evaluate, grouped_loss, load)

import numpy as np

EPOCHS = 24
RATE = 0.003
EXTENSIONS = {TURN_DAMAGE_VERSION: MANA_VERSION, TARGET_BRANCH_VERSION: ENTRY_VERSION}


def active_decisions(data, width):
    # A changed row can influence any other candidate through the group context.
    rows = np.any(data.x[:, width:] != 0, axis=1)
    active = np.logical_or.reduceat(rows, data.starts)
    if not np.any(active):
        raise ValueError("No decisions with new inputs")
    selected = np.repeat(active, data.counts)
    counts = data.counts[active]
    weights = data.weights[active]
    groups = None if data.groups is None else data.groups[selected]

    return Decisions(data.x[selected], counts, data.selected[active], np.cumsum(counts) - counts,
                     weights / weights.mean(), groups)


def input_scale(x):
    # Condition on nonzero observations. Rare columns must not collapse to +/- CLIP.
    values = x.astype(np.float32)
    count = np.maximum(1, np.count_nonzero(values, axis=0))
    rms = np.sqrt((values ** 2).sum(axis=0, dtype=np.float64) / count)
    return (1 / np.maximum(1, rms)).astype(np.float32)


def extend_inputs(model, manifest):
    columns = manifest["columns"]
    width = len(model["columns"])
    added = len(columns) - width
    if (added <= 0 or model["columns"] != columns[:width] or len(set(columns)) != len(columns)
            or model["featureVersion"] not in EXTENSIONS or EXTENSIONS[model["featureVersion"]] != manifest["version"]
            or model["clip"] != CLIP):
        raise ValueError("Expected a policy with appended columns")
    params = parameters(model)
    params[0] = np.pad(params[0], ((0, added), (0, 0)))
    # Zero must stay zero through normalization, even for very rare features.
    mean = np.asarray(model["mean"] + [0.] * added, dtype=np.float32)
    inverse = np.asarray(model["inverseStd"] + [1.] * added, dtype=np.float32)
    return params, (mean, inverse)


def train_extension(directory, checkpoint, seed=SEED, output=OUTPUT_ROOT):
    if type(seed) is not int or seed < 0:
        raise ValueError("Batch seed must be a non-negative integer")
    manifest = json.loads((directory / "manifest.json").read_text(encoding="utf-8"))
    model, digest = read_model(checkpoint)
    method = model.get("context", {}).get("method", INDEPENDENT)
    width = len(model["columns"])
    params, scaler = extend_inputs(model, manifest)
    seen, games = set(), set()
    report = dict(dataset=str(directory), checkpoint=str(checkpoint), sha256Parent=digest, seed=seed,
                  originalWidth=width, batch=BATCH_DECISIONS, rate=RATE, validation=[], active={}, dataHashes={})

    def subset(split):
        data = load(directory, manifest, split, seen, games, report)
        if method != INDEPENDENT and data.groups is None:
            raise ValueError("Missing source groups")
        part = active_decisions(data, width)
        report["active"][split] = len(part.counts)
        return part

    training = subset(TRAIN)
    scaler[1][width:] = input_scale(training.x[:, width:])
    validation = subset(VALIDATION)
    rng = np.random.default_rng(seed)
    inputs = params[0][width:]
    optimizer = Adam([inputs], RATE)
    best = float("inf")
    for epoch in range(EPOCHS + 1):
        if epoch:
            order = rng.permutation(len(training.counts))
            for pos in range(0, len(order), BATCH_DECISIONS):
                batch = order[pos:pos + BATCH_DECISIONS]
                x, counts, starts, correct, groups = batch_data(training, batch, scaler, True)
                cache, logits = predict(params, x, counts, starts, groups, method)
                _, delta = grouped_loss(logits, counts, starts, correct)
                delta *= np.repeat(training.weights[batch] / len(batch), counts)
                grad = gradients(params, cache, delta[:, None], method)[0]
                optimizer.update([inputs], [grad[width:]])

        metrics = evaluate(params, validation, scaler, method)
        loss = metrics["loss"]
        if not np.isfinite(loss):
            raise ValueError("Non-finite validation loss")
        report["validation"].append(metrics)
        print(f"Epoch {epoch} validation {loss:.5f} agreement {metrics['agreement']:.2%}", flush=True)
        if loss < best:
            best = loss
            report["bestEpoch"] = epoch
            snapshot = inputs.copy()
        if epoch - report["bestEpoch"] >= PATIENCE:
            break

    test = subset(TEST)
    inputs.fill(0)
    report["before"] = evaluate(params, test, scaler, method)
    inputs[:] = snapshot
    report["after"] = evaluate(params, test, scaler, method)
    output.mkdir(parents=True, exist_ok=True)
    folder = Path(tempfile.mkdtemp(prefix="extended-", dir=output))
    dense, context = context_export(params, method)
    schema = {"featureVersion": manifest["version"], "columns": manifest["columns"]}
    report["sha256"] = export_model(folder / (BEST + ".json"), schema, scaler, dense, None,
                                    output_activation="linear", context=context)
    save_json(folder / REPORT, report)
    print(folder, report["bestEpoch"], report["after"], flush=True)
    return folder


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    parser.add_argument("checkpoint", type=Path)
    parser.add_argument("--seed", type=int, default=SEED)
    args = parser.parse_args()
    train_extension(args.directory, args.checkpoint, args.seed)
