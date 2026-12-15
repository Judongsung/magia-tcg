import contextlib
import io
import json
import tempfile
import unittest
from pathlib import Path

from train_policy import BEST, POLICY_VERSION, first_maximum, grouped_loss, train_policy
from samples import SPLITS

import numpy as np


class PolicyTests(unittest.TestCase):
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
