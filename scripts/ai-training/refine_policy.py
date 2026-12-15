"""Mix imitation batches with pairs confirmed by independent continuations."""

import argparse
import itertools
import json
import tempfile
from pathlib import Path

from train import OUTPUT_ROOT, REPORT, export_model, save_json
from network import Adam, backward, forward, sigmoid
from train_policy import BEST, BATCH_DECISIONS, batch_data, evaluate, grouped_loss, load
from samples import TRAIN, VALIDATION, TEST
from policy_data import parameters, read_branches, read_model

import numpy as np

RATE = 0.0001
STEPS = 200
CHECK_INTERVAL = 20
PAIR_WEIGHT = 0.25
PAIR_BATCH = 128
SELECTION_SEED = 16373


def confirmed(values, n):
    result = []
    for i, j in itertools.combinations(range(values.shape[1]), 2):
        margin = values[:, i] - values[:, j]
        first = margin[:n].sum()
        if abs(first) >= 1 and np.sign(first) * margin[n:].sum() >= 1:
            result.append([i, j])
    return result


def pairs(rows, model, n):
    features, labels, weights = [], [], []
    for row in rows:
        values = np.asarray(row["outcomes"], dtype=np.float32)
        choices = row["features"]
        if (values.ndim != 2 or values.shape[1] != len(choices) or values.shape[0] not in (n, 2 * n)
                or not np.isin(values, [0, .5, 1]).all()):
            raise ValueError("Invalid paired outcomes")
        indices = confirmed(values, n)
        if indices != row["pairs"]:
            raise ValueError("Incorrectly confirmed pairs")
        for i, j in indices:
            advantage = float(np.mean(values[:, i] - values[:, j]))
            features.extend((choices[i], choices[j]))
            labels.append((1 + advantage) / 2)
            # Multiple comparisons from one board are correlated.
            weights.append(abs(advantage) / len(indices))
    if not labels:
        raise ValueError("No decisive pairs")
    x = np.asarray(features, dtype=np.float32)
    if x.shape[1] != len(model["columns"]) or not np.isfinite(x).all():
        raise ValueError("Invalid candidate features")
    x -= np.asarray(model["mean"], dtype=np.float32)
    x *= np.asarray(model["inverseStd"], dtype=np.float32)
    np.clip(x, -model["clip"], model["clip"], out=x)
    w = np.asarray(weights, dtype=np.float32)
    return x, np.asarray(labels, dtype=np.float32), w / w.sum()


def compare(logits, labels, weights):
    diff = logits[::2] - logits[1::2]
    loss = weights @ (np.logaddexp(0, diff) - labels * diff)
    gradient = weights * (sigmoid(diff) - labels)
    return float(loss), np.column_stack((gradient, -gradient)).reshape(-1, 1)


def mixed_step(params, optimizer, batch, imitation, scaler, preferences, rng):
    x, counts, starts, correct = batch_data(imitation, batch, scaler)
    features, labels, weights = preferences
    sample = rng.choice(len(labels), size=PAIR_BATCH, p=weights)
    pair_rows = (sample[:, None] * 2 + np.arange(2)).ravel()
    activations, logits = forward(params, np.concatenate((x, features[pair_rows])))
    _, delta = grouped_loss(logits[:len(x)], counts, starts, correct)
    delta *= np.repeat(imitation.weights[batch] / len(batch), counts)
    _, paired = compare(logits[len(x):], labels[sample], np.full(PAIR_BATCH, 1 / PAIR_BATCH, dtype=np.float32))
    gradient = np.concatenate((delta[:, None], PAIR_WEIGHT * paired))
    optimizer.update(params, backward(params, activations, gradient))


def refine(directory, checkpoint=None, parent=OUTPUT_ROOT):
    meta, behavior, rows = read_branches(directory)
    source = checkpoint or meta["model"]
    model, digest = read_model(source)
    if model["columns"] != behavior["columns"]:
        raise ValueError("Training and rollout features differ")
    dataset = Path(meta["dataset"])
    manifest = json.loads((dataset / "manifest.json").read_text(encoding="utf-8"))
    report = {"branches": str(directory), "source": str(source), "sourceHash": digest, "rate": RATE,
              "pairWeight": PAIR_WEIGHT, "dataHashes": {}, "validation": [], "seed": SELECTION_SEED}
    seen, games = set(), set()
    imitation = load(dataset, manifest, TRAIN, seen, games, report)
    validation = load(dataset, manifest, VALIDATION, seen, games, report)
    train, valid = (pairs([r for r in rows if r["split"] == split], model, meta["pairedSeeds"])
                    for split in (TRAIN, VALIDATION))
    report.update(trainingPairs=len(train[1]), validationPairs=len(valid[1]))
    if len(train[1]) < meta["target"][TRAIN] or len(valid[1]) < meta["target"][VALIDATION]:
        raise ValueError("Insufficient confirmed comparisons")
    params = parameters(model)
    scaler = tuple(np.asarray(model[key], dtype=np.float32) for key in ("mean", "inverseStd"))
    optimizer = Adam(params, RATE)
    rng = np.random.default_rng(SELECTION_SEED)
    best_loss = float("inf")
    for step in range(STEPS + 1):
        if step:
            batch = rng.integers(len(imitation.counts), size=BATCH_DECISIONS)
            mixed_step(params, optimizer, batch, imitation, scaler, train, rng)
        if step % CHECK_INTERVAL:
            continue
        metrics = evaluate(params, validation, scaler)
        paired, _ = compare(forward(params, valid[0])[1], *valid[1:])
        loss = metrics["loss"] + PAIR_WEIGHT * paired
        if not np.isfinite(loss):
            raise ValueError("Non-finite validation loss")
        report["validation"].append({"step": step, "pair": paired, "mixed": loss, **metrics})
        if loss < best_loss:
            best_loss = loss
            report["bestStep"] = step
            snapshot = [p.copy() for p in params]

    del imitation, validation
    test = load(dataset, manifest, TEST, seen, games, report)
    report["test"] = evaluate(snapshot, test, scaler)
    parent.mkdir(parents=True, exist_ok=True)
    out = Path(tempfile.mkdtemp(prefix="mixed-", dir=parent))
    report["sha256"] = export_model(out / (BEST + ".json"), model, scaler, snapshot, None, output_activation="linear")
    save_json(out / REPORT, report)
    print(out, flush=True)
    print("Best step", report["bestStep"], "validation", best_loss, "test", report["test"])
    return out


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    parser.add_argument("--checkpoint", type=Path)
    args = parser.parse_args()
    refine(args.directory, args.checkpoint)
