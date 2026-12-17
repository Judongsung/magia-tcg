import contextlib
import io
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from train_policy import BEST, POLICY_VERSION, first_maximum, grouped_loss, train_policy
from network import Adam, ADAM_EPSILON
from pooling import INDEPENDENT, MEAN, add_context, gradients, predict
from samples import SPLITS

import numpy as np


class PolicyTests(unittest.TestCase):
    def test_adamw_decay_does_not_enter_moments_or_shrink_bias(self):
        params = [np.ones((2, 1)), np.ones(1)]
        grads = [np.array([[0.], [2.]]), np.array([2.])]
        opt = Adam(params, .1, weight_decay=.2)
        opt.update(params, grads)
        change = .1 * 2 / (2 + ADAM_EPSILON)
        np.testing.assert_allclose(params[0][:, 0], [.98, .98 - change])
        np.testing.assert_allclose(params[1], [1. - change])
        self.assertEqual(opt.first[0][0, 0], 0.)
        self.assertEqual(opt.second[0][0, 0], 0.)

    def test_cosine_uses_initial_rate_and_stops_at_zero(self):
        params = [np.ones((1, 1))]
        opt = Adam(params, .001, weight_decay=.01, cosine_steps=3)
        rates = []
        for _ in range(4):
            rates.append(opt.current_rate())
            opt.update(params, [np.zeros_like(params[0])])
        np.testing.assert_allclose(rates, [.001, .0005, 0., 0.])
        np.testing.assert_allclose(params[0], (1 - .001 * .01) * (1 - .0005 * .01))
        self.assertEqual(Adam(params, .001, cosine_steps=1).current_rate(), .001)
        with self.assertRaises(ValueError):
            Adam(params, .001, weight_decay=-.01)

    def test_policy_can_disable_coupled_l2(self):
        for method in (INDEPENDENT, MEAN):
            params = [np.ones(shape) for shape in [(2, 4), 4, (4, 2), 2, (2, 1), 1]]
            add_context(params, method, 42)
            cache, _ = predict(params, np.ones((2, 2)), np.array([2]), np.array([0]), None, method)
            for grad in gradients(params, cache, np.zeros((2, 1)), method, decay=0.):
                np.testing.assert_array_equal(grad, 0.)

    def test_equal_input_ties_keep_the_first_move_but_distinct_inputs_do_not(self):
        x = np.array([[1], [1], [1], [2]])
        logits = np.array([1, 1 + 1e-7, 1, 1 + 1e-7])
        winners = first_maximum(x, logits, np.array([2, 2]), np.array([0, 2]))
        np.testing.assert_array_equal(winners, [0, 3])

    def test_ragged_softmax_is_local_and_stable(self):
        scores = np.array([1001., 1000., -1001., -1000., -1002.])
        counts = np.array([2, 3])
        starts = np.array([0, 2])
        labels = np.array([1, 3])
        loss, delta = grouped_loss(scores, counts, starts, labels)
        self.assertAlmostEqual(loss[0], np.log1p(np.exp(1)))
        self.assertAlmostEqual(loss[1], np.log(1 + np.exp(-1) + np.exp(-2)))
        np.testing.assert_allclose(np.add.reduceat(delta, starts), [0, 0], atol=1e-12)
        for i in range(len(scores)):
            step = np.zeros_like(scores)
            step[i] = 1e-5
            plus = grouped_loss(scores + step, counts, starts, labels)[0].sum()
            minus = grouped_loss(scores - step, counts, starts, labels)[0].sum()
            self.assertAlmostEqual((plus - minus) / 2e-5, delta[i], places=6)

    def test_training_checkpoints_and_incomplete_rows(self):
        with tempfile.TemporaryDirectory() as tmp, contextlib.redirect_stdout(io.StringIO()):
            path = Path(tmp)
            manifest = {"version": POLICY_VERSION, "columns": ["quality", "fixed"], "splits": {}}
            for i, split in enumerate(SPLITS):
                labels = [[2, 1, 1, 1, 0], [3, 0, 2, 2, 1]]
                row = {"seed": i, "hash": str(i), "labels": labels}
                (path / (split + ".jsonl")).write_text(json.dumps(row), encoding="utf-8")
                x = np.array([[-1, 1], [2, 1], [2, 1], [-1, 1], [0, 1]], dtype=np.int8)
                x.tofile(path / (split + ".bin"))
                manifest["splits"][split] = {"games": 1, "decisions": 2, "candidates": 5, "missing": 1}
            (path / "manifest.json").write_text(json.dumps(manifest), encoding="utf-8")
            output = train_policy(path, path, epochs=25)
            report = json.loads((output / "report.json").read_text(encoding="utf-8"))
            model = json.loads((output / "best.json").read_text(encoding="utf-8"))
            self.assertEqual(model["layers"][-1]["activation"], "linear")
            self.assertEqual(report["models"][BEST]["test"]["agreement"], 1)
            self.assertAlmostEqual(report["models"][BEST]["test"]["includingMisses"], 2 / 3)
            self.assertTrue((output / "first.json").exists())
            scheduled = train_policy(path, path, epochs=3, rate=.001, adamw=.01, cosine=True,
                                     checkpoints=[3], batch_size=1)
            study = json.loads((scheduled / "report.json").read_text(encoding="utf-8"))
            self.assertEqual(study["optimizer"], dict(name="AdamW", weightDecay=.01, policyL2=0., cosineSteps=6))
            self.assertEqual(study["batch"], 1)
            self.assertEqual(report["batch"], 512)
            with self.assertRaisesRegex(ValueError, "Batch size"):
                train_policy(path, path, batch_size=0)
            self.assertEqual(study["rate"], .001)
            self.assertEqual(report["optimizer"]["name"], "Adam")

            # Force an immediate early stop unless a later checkpoint was requested.
            with patch("train_policy.PATIENCE", 0):
                trial = train_policy(path, path, epochs=25, checkpoints=[2, 5])
            saved = json.loads((trial / "report.json").read_text(encoding="utf-8"))
            self.assertEqual(len(saved["validation"]), 5)
            self.assertEqual(set(saved["models"]), {"first", "epoch-2", "epoch-5", "best"})
            self.assertEqual(saved["models"]["first"], report["models"]["first"])
            self.assertTrue((trial / "epoch-5.json").exists())
            for invalid in (0, 26):
                with self.assertRaisesRegex(ValueError, "Checkpoint epochs"):
                    train_policy(path, path, epochs=25, checkpoints=[invalid])

            def model_hash(seed):
                trial = train_policy(path, path, epochs=1, seed=seed)
                run = json.loads((trial / "report.json").read_text(encoding="utf-8"))
                self.assertEqual(run["seed"], seed)

                return run["models"][BEST]["sha256"]

            previous = model_hash(42)
            self.assertEqual(previous, model_hash(42))
            self.assertNotEqual(previous, model_hash(43))
            (path / "train.bin").write_bytes(b"")
            with self.assertRaisesRegex(ValueError, "incomplete"):
                train_policy(path, path, epochs=1)


if __name__ == "__main__":
    unittest.main()
