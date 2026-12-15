"""Mix imitation batches with pairs confirmed by independent continuations."""

import argparse
import itertools
import json
import tempfile
from pathlib import Path

from train import OUTPUT_ROOT, REPORT, export_model, save_json
from network import Adam, sigmoid
from pooling import INDEPENDENT, predict, gradients, context_export
from train_policy import BEST, BATCH_DECISIONS, batch_data, evaluate, grouped_loss, load, ranges
from samples import TRAIN, VALIDATION, TEST
from policy_data import parameters, read_branches, read_model

import numpy as np

RATE = 0.0001
STEPS = 600
CHECK_INTERVAL = 50
PATIENCE = 3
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


def preferences(rows, model, n):
    _, labels, weights = pairs(rows, model, n)
    edges = [(row["decision"], row["indices"][a], row["indices"][b])
             for row in rows for a, b in row["pairs"]]
    return np.asarray(edges), labels, weights


def comparison_batch(data, scaler, edges):
    # Even unselected candidates participate in the context. Gather the two logits only after scoring.
    decisions, inverse = np.unique(edges[:, 0], return_inverse=True)
    x, counts, starts, _, groups = batch_data(data, decisions, scaler, True)
    positions = (starts[inverse, None] + edges[:, 1:]).ravel()
    return x, counts, starts, groups, positions


def mixed_step(params, optimizer, batch, imitation, scaler, preferences, rng, method):
    x, counts, _, correct, groups = batch_data(imitation, batch, scaler, True)
    edges, labels, weights = preferences
    sample = rng.choice(len(labels), size=PAIR_BATCH, p=weights)
    context, sizes, _, sources, positions = comparison_batch(imitation, scaler, edges[sample])
    lengths = np.concatenate((counts, sizes))
    all_groups = None if groups is None else np.concatenate((groups, sources))
    cache, logits = predict(params, np.vstack((x, context)), lengths, ranges(lengths), all_groups, method)
    _, delta = grouped_loss(logits[:len(x)], counts, ranges(counts), correct)
    delta *= np.repeat(imitation.weights[batch] / len(batch), counts)
    _, paired = compare(logits[positions + len(x)], labels[sample], np.full(PAIR_BATCH, 1 / PAIR_BATCH, dtype=np.float32))
    gradient = np.zeros_like(logits)
    gradient[:len(x)] = delta
    np.add.at(gradient, positions + len(x), PAIR_WEIGHT * paired[:, 0])
    optimizer.update(params, gradients(params, cache, gradient[:, None], method))


def refine(directory, checkpoint=None, parent=OUTPUT_ROOT, training_data=None, steps=STEPS):
    if steps <= 0 or steps % CHECK_INTERVAL:
        raise ValueError(f"Steps must be a positive multiple of {CHECK_INTERVAL}")
    meta, behavior, rows = read_branches(directory, training_data)
    source = checkpoint or meta["model"]
    model, digest = read_model(source)
    dataset = training_data or Path(meta["dataset"])
    manifest = json.loads((dataset / "manifest.json").read_text(encoding="utf-8"))
    if (model["columns"] != behavior["columns"] or model["columns"] != manifest["columns"]
            or manifest["version"] != model["featureVersion"]):
        raise ValueError("Training and rollout features differ")
    method = model.get("context", {}).get("method", INDEPENDENT)
    report = {"branches": str(directory), "source": str(source), "sourceHash": digest, "rate": RATE,
              "pairWeight": PAIR_WEIGHT, "dataHashes": {}, "validation": [], "seed": SELECTION_SEED,
              "dataset": str(dataset), "pooling": method, "maxSteps": steps, "patience": PATIENCE}
    seen, games = set(), set()
    imitation = load(dataset, manifest, TRAIN, seen, games, report)
    validation = load(dataset, manifest, VALIDATION, seen, games, report)
    train, valid = (preferences([r for r in rows if r["split"] == split], model, meta["pairedSeeds"])
                    for split in (TRAIN, VALIDATION))
    report.update(trainingPairs=len(train[1]), validationPairs=len(valid[1]))
    for split, groups in ((TRAIN, train), (VALIDATION, valid)):
        positions = len(np.unique(groups[0][:, 0]))
        report[split + "Positions"] = positions
        if positions < meta.get("positionTarget", {}).get(split, 0) or len(groups[1]) < meta.get("target", {}).get(split, 0):
            raise ValueError("Insufficient confirmed comparisons")
    params = parameters(model)
    scaler = tuple(np.asarray(model[key], dtype=np.float32) for key in ("mean", "inverseStd"))
    validation_batch = comparison_batch(validation, scaler, valid[0])
    optimizer = Adam(params, RATE)
    rng = np.random.default_rng(SELECTION_SEED)
    best_loss = float("inf")
    for step in range(steps + 1):
        if step:
            batch = rng.integers(len(imitation.counts), size=BATCH_DECISIONS)
            mixed_step(params, optimizer, batch, imitation, scaler, train, rng, method)
        if step % CHECK_INTERVAL:
            continue
        metrics = evaluate(params, validation, scaler, method)
        _, scores = predict(params, *validation_batch[:-1], method)
        paired, _ = compare(scores[validation_batch[-1]], *valid[1:])
        loss = metrics["loss"] + PAIR_WEIGHT * paired
        if not np.isfinite(loss):
            raise ValueError("Non-finite validation loss")
        report["validation"].append({"step": step, "pair": paired, "mixed": loss, **metrics})
        print(f"Step {step} validation {loss:.5f} imitation {metrics['loss']:.5f} pair {paired:.5f}", flush=True)
        if loss < best_loss:
            best_loss = loss
            report["bestStep"] = step
            snapshot = [p.copy() for p in params]
        if step - report["bestStep"] >= PATIENCE * CHECK_INTERVAL:
            break

    del imitation, validation
    test = load(dataset, manifest, TEST, seen, games, report)
    report["test"] = evaluate(snapshot, test, scaler, method)
    parent.mkdir(parents=True, exist_ok=True)
    out = Path(tempfile.mkdtemp(prefix="mixed-", dir=parent))
    dense, context = context_export(snapshot, method)
    report["sha256"] = export_model(out / (BEST + ".json"), model, scaler, dense, None, output_activation="linear", context=context)
    save_json(out / REPORT, report)
    print(out, flush=True)
    print("Best step", report["bestStep"], "validation", best_loss, "test", report["test"])
    return out


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    parser.add_argument("--checkpoint", type=Path)
    parser.add_argument("--dataset", type=Path)
    parser.add_argument("--steps", type=int, default=STEPS)
    args = parser.parse_args()
    refine(args.directory, args.checkpoint, training_data=args.dataset, steps=args.steps)
