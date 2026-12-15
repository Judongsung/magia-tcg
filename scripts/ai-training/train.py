"""Train and compare offline value models; never publish to the game bundle."""

import argparse
import hashlib
import json
import os
import platform
import tempfile
import time
from dataclasses import asdict
from pathlib import Path

# Configure the numerical libraries before NumPy is loaded.
for variable in ("OMP_NUM_THREADS", "OPENBLAS_NUM_THREADS", "MKL_NUM_THREADS", "BLIS_NUM_THREADS"):
    os.environ[variable] = "1"

import numpy as np

from network import BATCH_SIZE, L2, MODELS, PATIENCE, SEED, fit, metrics, predict_logits
from samples import CLIP, TEST, TRAIN, VALIDATION, fit_scaler, load_split, normalize, read_manifest

OUTPUT_ROOT = Path("temp/ai-models")
MODEL_VERSION = 1
DEFAULT_EPOCHS = 20
REPORT = "report.json"
OPENING_END = 6
MIDGAME_END = 12


def save_json(path: Path, value: dict):
    path.write_text(json.dumps(value, ensure_ascii=False, allow_nan=False, indent=2 if path.name == REPORT else None),
                    encoding="utf-8")


def export_model(path, manifest, scaler, params):
    mean, inverse = scaler
    layers = []
    for index in range(0, len(params), 2):
        matrix, bias = params[index:index + 2]
        # Each row holds all input weights for a single output neuron.
        layers.append({
            "inputs": matrix.shape[0],
            "outputs": matrix.shape[1],
            "weights": matrix.T.ravel().tolist(),
            "bias": bias.tolist(),
            "activation": "sigmoid" if index == len(params) - 2 else "relu",
        })
    save_json(path, {
        "modelVersion": MODEL_VERSION, "featureVersion": manifest["featureVersion"],
        "columns": manifest["columns"], "mean": mean.tolist(), "inverseStd": inverse.tolist(),
        "clip": CLIP, "layers": layers,
    })
    return hashlib.sha256(path.read_bytes()).hexdigest()


def evaluate_test(logits, data):
    scores = metrics(logits, data.y, data.weights)
    # Keep the original per-game weights within each turn range.
    groups = {
        "opening": data.turns <= OPENING_END,
        "midgame": (data.turns > OPENING_END) & (data.turns <= MIDGAME_END),
        "late": data.turns > MIDGAME_END,
    }
    scores["byPhase"] = {}
    for phase, mask in groups.items():
        if mask.any():
            subset = metrics(logits[mask], data.y[mask], data.weights[mask])
            scores["byPhase"][phase] = {
                "rows": int(mask.sum()), "logLoss": subset["logLoss"], "brier": subset["brier"],
            }
    return scores


def train(folder: Path, parent: Path, epochs: int):
    started = time.perf_counter()
    manifest = read_manifest(folder)
    parent.mkdir(parents=True, exist_ok=True)
    output = Path(tempfile.mkdtemp(prefix=folder.name + "-", dir=parent))
    print(f"Model directory: {output}", flush=True)
    previous_seeds = set()
    report = {
        "dataset": str(folder), "featureVersion": manifest["featureVersion"], "splits": manifest["splits"],
        "numpy": np.__version__, "python": platform.python_version(), "seed": SEED, "maxEpochs": epochs,
        "batchSize": BATCH_SIZE, "patience": PATIENCE, "l2": L2, "dataHashes": {}, "models": {},
        "phaseEndTurns": {"opening": OPENING_END, "midgame": MIDGAME_END},
    }

    def load(name):
        data = load_split(folder, manifest, name, previous_seeds)
        previous_seeds.update(data.seeds)
        report["dataHashes"][name] = data.digest
        print(f"{name}: {len(data.y)} positions, {len(data.seeds)} seeds", flush=True)
        return data

    training = load(TRAIN)
    scaler = fit_scaler(training)
    normalize(training, *scaler)
    validation = load(VALIDATION)
    normalize(validation, *scaler)
    candidates = {}
    for spec in MODELS:
        params, best_epoch, history = fit(training, validation, spec, epochs)
        candidates[spec.name] = params
        model = output / (spec.name + ".json")
        report["models"][spec.name] = {
            "spec": asdict(spec), "parameters": sum(p.size for p in params),
            "bestEpoch": best_epoch, "validationLoss": history,
            "validation": metrics(predict_logits(params, validation.x), validation.y, validation.weights),
            "sha256": export_model(model, manifest, scaler, params),
        }

    # Freeze the choice before loading test labels. Both models remain available for auditing.
    selected = min(candidates, key=lambda name: report["models"][name]["validation"]["logLoss"])
    report["selected"] = selected
    del training, validation
    test = load(TEST)
    normalize(test, *scaler)
    report["constantHalf"] = evaluate_test(np.zeros_like(test.y), test)
    for name, params in candidates.items():
        scores = evaluate_test(predict_logits(params, test.x), test)
        report["models"][name]["test"] = scores
        print(f"{name}: test loss {scores['logLoss']:.6f}, Brier {scores['brier']:.6f}, ECE {scores['ece']:.6f}")

    report["elapsedSeconds"] = time.perf_counter() - started
    save_json(output / REPORT, report)
    print(f"Selected on validation: {selected}. Report: {output / REPORT}", flush=True)
    return output


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("dataset", type=Path)
    parser.add_argument("--epochs", type=int, default=DEFAULT_EPOCHS)
    args = parser.parse_args()
    if args.epochs < 1:
        parser.error("--epochs must be positive")
    train(args.dataset, OUTPUT_ROOT, args.epochs)
