"""Fine-tune a cloned policy on paired continuations. No game or search code in training."""

import argparse
import hashlib
import itertools
import json
import tempfile
from pathlib import Path

from train import OUTPUT_ROOT, REPORT, export_model, save_json
from network import Adam, backward, forward, sigmoid
from train_policy import BEST, POLICY_VERSION

import numpy as np

RATE = 0.0001
STEPS = 20
VALIDATION_MODULUS = 5
MIN_ADVANTAGE = 0.25
SELECTION_SEED = 16373


def pairs(rows, model):
    features, labels, weights = [], [], []
    for row in rows:
        values = np.asarray(row["outcomes"], dtype=np.float32)
        choices = row["features"]
        if values.ndim != 2 or values.shape[1] != len(choices) or not np.isin(values, [0, .5, 1]).all():
            raise ValueError("Invalid paired outcomes")
        for i, j in itertools.combinations(range(len(choices)), 2):
            advantage = float(np.mean(values[:, i] - values[:, j]))
            if abs(advantage) < MIN_ADVANTAGE:
                continue
            features.extend((choices[i], choices[j]))
            labels.append((1 + advantage) / 2)
            weights.append(abs(advantage))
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


def refine(directory, parent=OUTPUT_ROOT):
    meta = json.loads((directory / "manifest.json").read_text(encoding="utf-8"))
    raw = Path(meta["model"]).read_bytes()
    if hashlib.sha256(raw).hexdigest() != meta["sha256"]:
        raise ValueError("Checkpoint hash mismatch")
    model = json.loads(raw)
    if model["featureVersion"] != POLICY_VERSION or model["layers"][-1]["activation"] != "linear":
        raise ValueError("Expected a policy checkpoint")
    with (directory / "branches.jsonl").open(encoding="utf-8") as stream:
        rows = [json.loads(line) for line in stream]
    if len(rows) != meta["count"] or len(set(r["seed"] for r in rows)) != len(rows):
        raise ValueError("Incomplete or duplicated branch seeds")
    for row in rows:
        if len(row["outcomes"]) != meta["pairedSeeds"] or len(set(row["seeds"])) != meta["pairedSeeds"]:
            raise ValueError("Incorrect paired sample count")

    np.random.default_rng(SELECTION_SEED).shuffle(rows)
    train = pairs([r for i, r in enumerate(rows) if i % VALIDATION_MODULUS], model)
    valid = pairs(rows[::VALIDATION_MODULUS], model)
    params = []
    for layer in model["layers"]:
        matrix = np.asarray(layer["weights"], dtype=np.float32).reshape(layer["outputs"], layer["inputs"])
        params.extend((matrix.T.copy(), np.asarray(layer["bias"], dtype=np.float32)))
    optimizer = Adam(params, RATE)
    losses = []
    best = None
    for step in range(STEPS + 1):
        if step:
            activations, logits = forward(params, train[0])
            _, delta = compare(logits, *train[1:])
            optimizer.update(params, backward(params, activations, delta))
        _, logits = forward(params, valid[0])
        loss, _ = compare(logits, *valid[1:])
        if not np.isfinite(loss):
            raise ValueError("Non-finite validation loss")
        if step and (best is None or loss < losses[best]):
            best = step
            snapshot = [p.copy() for p in params]
        losses.append(loss)

    parent.mkdir(parents=True, exist_ok=True)
    out = Path(tempfile.mkdtemp(prefix="refined-", dir=parent))
    scaler = tuple(np.array(model[key]) for key in ("mean", "inverseStd"))
    digest = export_model(out / (BEST + ".json"), model, scaler, snapshot, None, output_activation="linear")
    report = {"branches": str(directory), "sourceHash": meta["sha256"], "sha256": digest, "rate": RATE,
              "trainingPairs": len(train[1]), "validationPairs": len(valid[1]), "validationLoss": losses,
              "bestStep": best, "improved": losses[best] < losses[0]}
    save_json(out / REPORT, report)
    print(out, report)
    return out


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    refine(parser.parse_args().directory)
