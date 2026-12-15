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

from network import BATCH_SIZE, L2, MLP, MODELS, PATIENCE, SEED, ModelSpec, calibrate, fit, log_loss, metrics, predict_score
from samples import CLIP, TEST, TRAIN, TURN_FEATURE_VERSION, VALIDATION, fit_scaler, load_split, normalize, read_manifest

OUTPUT_ROOT = Path("temp/ai-models")
MODEL_VERSION = 1
DEFAULT_EPOCHS = 20
REPORT = "report.json"
OPENING_END = 6
MIDGAME_END = 12
INITIAL_SEEDS = (SEED, 63143, 79031)
ARCHITECTURES = {"A": MLP.hidden, "B": (128, 64), "C": (64, 48, 32), "D": (128, 64, 32)}


def save_json(path: Path, value: dict):
    path.write_text(json.dumps(value, ensure_ascii=False, allow_nan=False, indent=2 if path.name == REPORT else None),
                    encoding="utf-8")


def export_model(path, manifest, scaler, params, calibration, output_activation="sigmoid", context=None):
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
            "activation": output_activation if index == len(params) - 2 else "relu",
        })
    save_json(path, {
        "modelVersion": MODEL_VERSION, "featureVersion": manifest["featureVersion"],
        "calibration": calibration,
        "columns": manifest["columns"], "mean": mean.tolist(), "inverseStd": inverse.tolist(),
        "clip": CLIP, "layers": layers,
        **({"context": context} if context else {}),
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


def capacity_summary(models):
    summary = {}
    for name in ARCHITECTURES:
        runs = [key for key in models if models[key]["architecture"] == name]
        runs.sort(key=lambda key: models[key]["validation"]["logLoss"])
        losses = [models[key]["validation"]["logLoss"] for key in runs]
        summary[name] = {
            "representative": runs[len(runs) // 2], "validationMean": float(np.mean(losses)),
            "validationStd": float(np.std(losses, ddof=1)),
        }
    return summary


def train(folder: Path, parent: Path, epochs: int, capacity=False):
    started = time.perf_counter()
    manifest = read_manifest(folder)
    if capacity and manifest["featureVersion"] != TURN_FEATURE_VERSION:
        raise ValueError("Capacity comparison requires a turn-end dataset")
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
        if data.heuristic is not None:
            if name == TRAIN:
                report["calibration"] = calibrate(data)
            calibration = report["calibration"]
            data.offset = calibration["scale"] * data.heuristic + calibration["bias"]
            report.setdefault("heuristic", {})[name] = metrics(data.offset, data.y, data.weights)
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
    runs = [(spec, None, None) for spec in MODELS]
    if capacity:
        runs = [(ModelSpec(f"{name}-{seed}", hidden, MLP.rate), name, seed)
                for seed in INITIAL_SEEDS for name, hidden in ARCHITECTURES.items()]
    for spec, architecture, seed in runs:
        before = time.perf_counter()
        params, best_epoch, history = fit(training, validation, spec, epochs, seed)
        candidates[spec.name] = params
        model = output / (spec.name + ".json")
        report["models"][spec.name] = {
            "spec": asdict(spec), "parameters": sum(p.size for p in params),
            "bestEpoch": best_epoch, "validationLoss": history,
            "validation": metrics(predict_score(params, validation), validation.y, validation.weights),
            "sha256": export_model(model, manifest, scaler, params, report.get("calibration")),
        }
        if capacity:
            report["models"][spec.name].update(
                architecture=architecture, initialSeed=seed, elapsedSeconds=time.perf_counter() - before,
                trainLoss=log_loss(predict_score(params, training), training.y, training.weights),
            )

    # Freeze the choice before loading test labels. Both models remain available for auditing.
    if capacity:
        groups = capacity_summary(report["models"])
        report["architectures"] = groups
        winner = min(groups, key=lambda name: groups[name]["validationMean"])
        selected = groups[winner]["representative"]
    else:
        selected = min(candidates, key=lambda name: report["models"][name]["validation"]["logLoss"])
    report["selected"] = selected
    del training, validation
    test = load(TEST)
    normalize(test, *scaler)
    report["constantHalf"] = evaluate_test(np.zeros_like(test.y), test)
    for name, params in candidates.items():
        scores = evaluate_test(predict_score(params, test), test)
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
    parser.add_argument("--capacity", action="store_true", help="Compare four residual networks at three initial seeds")
    args = parser.parse_args()
    if args.epochs < 1:
        parser.error("--epochs must be positive")
    train(args.dataset, OUTPUT_ROOT, args.epochs, args.capacity)
