import contextlib
import io
import json
import tempfile
import unittest
from pathlib import Path

from train import ARCHITECTURES, INITIAL_SEEDS, evaluate_test, train

import numpy as np

from network import L2, MODELS, calibrate, gradients, initialize, log_loss, metrics, predict_logits, sigmoid
from samples import SPLITS, TURN_FEATURE_VERSION, Samples, fit_scaler, load_split, normalize, read_manifest


def example_dataset(folder, residual=False):
    manifest = {
        "featureVersion": 1, "dimension": 2, "columns": ["signal", "constant"],
        "rejected": 0, "splits": {},
    }
    if residual:
        manifest["featureVersion"] = TURN_FEATURE_VERSION
    for index, name in enumerate(SPLITS):
        games = 128 if not index else 24
        manifest["splits"][name] = {"rows": 2 * games, "games": games}
        with (folder / (name + ".jsonl")).open("w", encoding="utf-8") as stream:
            for game in range(games):
                for side in (0, 1):
                    row = {"source": 0, "matchId": game, "seed": index + 1, "turn": 1, "owner": side,
                           "features": [2 * side - 1, 1], "label": side, "weight": 0.5}
                    if residual:
                        row["heuristic"] = (2 * side - 1) * (-1 if game % 4 == 0 else 1)
                    stream.write(json.dumps(row) + "\n")
    (folder / "manifest.json").write_text(json.dumps(manifest), encoding="utf-8")


class TrainingTests(unittest.TestCase):
    def test_capacity_representatives_use_median_validation_loss(self):
        with tempfile.TemporaryDirectory() as root, contextlib.redirect_stdout(io.StringIO()):
            folder = Path(root)
            example_dataset(folder)
            with self.assertRaisesRegex(ValueError, "turn-end"):
                train(folder, folder, 1, capacity=True)
            example_dataset(folder, residual=True)
            output = train(folder, folder, 2, capacity=True)
            report = json.loads((output / "report.json").read_text(encoding="utf-8"))
            self.assertEqual(set(report["architectures"]), set(ARCHITECTURES))
            for key, group in report["architectures"].items():
                runs = [m for m in report["models"].values() if m["architecture"] == key]
                self.assertEqual([m["initialSeed"] for m in runs], list(INITIAL_SEEDS))
                losses = [m["validation"]["logLoss"] for m in runs]
                self.assertAlmostEqual(group["validationMean"], np.mean(losses))
                representative = report["models"][group["representative"]]
                self.assertAlmostEqual(representative["validation"]["logLoss"], np.median(losses))

    def test_residual_uses_frozen_baseline(self):
        with tempfile.TemporaryDirectory() as root, contextlib.redirect_stdout(io.StringIO()):
            folder = Path(root)
            example_dataset(folder, residual=True)
            training = load_split(folder, read_manifest(folder), "train", set())
            calibration = calibrate(training)
            self.assertAlmostEqual(calibration["scale"], np.log(3), places=6)
            result = train(folder, folder, epochs=4)
            report = json.loads((result / "report.json").read_text(encoding="utf-8"))
            model = json.loads((result / "logistic.json").read_text(encoding="utf-8"))
            self.assertEqual(model["calibration"], calibration)
            self.assertAlmostEqual(report["heuristic"]["test"]["brier"], 0.1875)
            self.assertLess(report["models"]["logistic"]["test"]["brier"], 0.1875)

    def test_gradient_matches_loss_for_both_models(self):
        rng = np.random.default_rng(42)
        x = rng.normal(size=(7, 5))
        weights = np.arange(1, 8) / 4
        y = np.array([0, 1, 0.5, 1, 0, 0, 1])
        for spec in MODELS:
            params = [p.astype(float) for p in initialize(5, spec, rng)]
            analytic = gradients(params, x, y, weights)

            def objective():
                penalty = L2 * sum(np.square(matrix).sum() for matrix in params[::2]) / 2
                return log_loss(predict_logits(params, x), y, weights) + penalty

            for param, grad in zip(params, analytic):
                coordinate = np.argmax(np.abs(grad))
                original = param.flat[coordinate]
                h = 1e-6
                param.flat[coordinate] = original + h
                plus = objective()
                param.flat[coordinate] = original - h
                minus = objective()
                param.flat[coordinate] = original
                self.assertAlmostEqual(grad.flat[coordinate], (plus - minus) / (2 * h), places=6)

    def test_constant_features_and_weighted_metrics(self):
        data = Samples(np.array([[1, 3], [5, 3]], dtype=np.float32), np.array([1, 0]),
                       np.array([3, 1]), np.array([1, 2]), set(), "")
        mean, scale = fit_scaler(data)
        np.testing.assert_allclose(mean, [2, 3])
        self.assertEqual(scale[1], 0)
        data.x[0, 1] = 9
        normalize(data, mean, scale)
        self.assertEqual(data.x[0, 1], 0)
        result = metrics(np.zeros(2), data.y, data.weights)
        self.assertAlmostEqual(result["logLoss"], np.log(2))
        self.assertAlmostEqual(result["brier"], 0.25)
        self.assertAlmostEqual(result["ece"], 0.25)

    def test_shared_seed_and_truncated_file_fail(self):
        with tempfile.TemporaryDirectory() as root:
            folder = Path(root)
            example_dataset(folder)
            manifest = read_manifest(folder)
            with self.assertRaisesRegex(ValueError, "shared seed"):
                load_split(folder, manifest, "test", {3})
            (folder / "train.jsonl").write_text("", encoding="utf-8")
            with self.assertRaisesRegex(ValueError, "incomplete"):
                load_split(folder, manifest, "train", set())

    def test_phases_preserve_turn_boundaries(self):
        turns = np.array([1, 6, 7, 12, 13])
        data = Samples(np.zeros((5, 1)), np.ones(5), np.ones(5), turns, set(), "")
        groups = evaluate_test(np.array([0, 0, 1, 1, 2]), data)["byPhase"]
        self.assertEqual({k: v["rows"] for k, v in groups.items()}, {"opening": 2, "midgame": 2, "late": 1})
        self.assertGreater(groups["opening"]["brier"], groups["midgame"]["brier"])
        self.assertGreater(groups["midgame"]["brier"], groups["late"]["brier"])

    def test_export_predictions_and_validation_selection(self):
        with tempfile.TemporaryDirectory() as root, contextlib.redirect_stdout(io.StringIO()):
            folder = Path(root)
            example_dataset(folder)
            result = train(folder, folder, epochs=4)
            report = json.loads((result / "report.json").read_text(encoding="utf-8"))
            models = report["models"]
            self.assertEqual(report["selected"], min(models, key=lambda name: models[name]["validation"]["logLoss"]))
            for name, info in models.items():
                self.assertLess(info["test"]["brier"], 0.25)
                self.assertAlmostEqual(info["validation"]["logLoss"], min(info["validationLoss"]))
                model = json.loads((result / (name + ".json")).read_text(encoding="utf-8"))
                x = (np.array([[-1, 1], [1, 1]]) - model["mean"]) * model["inverseStd"]
                for layer in model["layers"]:
                    matrix = np.array(layer["weights"]).reshape(layer["outputs"], layer["inputs"])
                    x = x @ matrix.T + layer["bias"]
                    x = np.maximum(x, 0) if layer["activation"] == "relu" else sigmoid(x)
                self.assertAlmostEqual(info["test"]["brier"], np.mean((x[:, 0] - [0, 1]) ** 2), places=6)


if __name__ == "__main__":
    unittest.main()
