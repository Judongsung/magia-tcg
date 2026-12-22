import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from train_policy import Decisions, POLICY_VERSION, auxiliary_errors, train_policy
from auxiliary import IMMEDIATE, SHUFFLED, TURN, Transitions, auxiliary_loss, load_transitions
from pooling import MEAN, predict, gradients
from policy_data import parameters

import numpy as np


class AuxiliaryTests(unittest.TestCase):
    def test_export_batches_preserve_full_loss_with_unlabelled_rows_and_short_tail(self):
        rng = np.random.default_rng(173)
        params = [rng.uniform(.1, 1, s) for s in [(3, 4), (4,), (4, 2), (2,), (2, 1), (1,), (4, 2)]]
        counts = np.array([2, 2, 3, 2, 2])
        data = Decisions(rng.uniform(.1, 1, (11, 3)), counts, np.zeros(5, int), counts.cumsum() - counts,
                         np.array([1., .4, 2., 1., .6]), np.zeros(11, int))
        targets = Transitions(np.array([0, 0, 2, 0, 2]), np.tile([1, 0], (5, 1)), rng.normal(size=(5, 2, 3)))
        args = (params, rng.normal(size=(2, 3)), data, (np.zeros(3), np.ones(3)), MEAN, None, targets)
        full = auxiliary_errors(*args)
        with patch("train_policy.BATCH_DECISIONS", 2):
            batched = auxiliary_errors(*args)
        for key in full:
            self.assertAlmostEqual(full[key], batched[key])

    def test_contrast_gradients_and_missing_rows(self):
        rng = np.random.default_rng(1321)
        params = [rng.uniform(.1, 1, s) for s in [(3, 4), (4,), (4, 2), (2,), (2, 1), (1,), (4, 2)]]
        head = rng.normal(size=(2, 3))
        x = rng.uniform(.1, 1, (8, 3))
        counts, starts = np.array([3, 2, 3]), np.array([0, 3, 5])
        sample = (np.array([2, 0, 7, 6, 5]), np.array([2, 3]), rng.normal(size=(5, 3)), np.array([True, False, True]))
        weights = np.array([1., 1., .5])

        def loss():
            activations, scores = predict(params, x, counts, starts, None, MEAN)
            value, dh, dw = auxiliary_loss(activations[2], head, sample, weights)
            self.assertTrue((dh[[1, 3, 4]] == 0).all())
            grad = gradients(params, activations, np.zeros((len(scores), 1)), MEAN, decay=0, hidden_delta=dh)
            return value, [*grad, dw]

        _, grads = loss()
        self.assertGreater(np.linalg.norm(grads[2]), 0)
        for p, grad in zip([*params, head], grads, strict=True):
            for i in np.ndindex(p.shape):
                original = p[i]
                p[i] = original + 1e-5
                plus = loss()[0]
                p[i] = original - 1e-5
                minus = loss()[0]
                p[i] = original
                self.assertAlmostEqual(grad[i], (plus - minus) / 2e-5, places=6)

    def test_alignment_shuffle_and_player_export(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            schema = {"columns": ["health"], "candidates": 4}
            manifest = {"version": POLICY_VERSION, "columns": ["cost"], "splits": {}, "transitions": schema}
            changes = {"indices": [2, 0], "outcomes": [[[1], [3]], [[-2], [-4]]]}
            data = Decisions(np.arange(5)[:, None], np.array([2, 3]), np.array([0, 1]), np.array([0, 2]), np.ones(2))
            for i, split in enumerate(["train", "validation", "test"]):
                row = {"seed": i, "hash": str(i), "labels": [[2, 0, 1, 1, 0, [0, 1]], [3, 1, 2, 2, 1, [0, 0, 2]]]}
                (root / (split + ".jsonl")).write_text(json.dumps(row))
                delta = {"hash": str(i), "steps": {"2": changes}}
                (root / (split + ".transitions.jsonl")).write_text(json.dumps(delta))
                data.x.astype(np.int8).tofile(root / (split + ".bin"))
                manifest["splits"][split] = {"games": 1, "decisions": 2, "candidates": 5, "missing": 0}
            (root / "manifest.json").write_text(json.dumps(manifest))

            def batch(mode):
                transitions = load_transitions(root, "train", schema, data, mode, 44)
                return transitions.batch(np.array([1, 0]), np.array([0, 3]))

            ids, counts, values, valid = batch(TURN)
            np.testing.assert_array_equal(ids, [2, 0])
            np.testing.assert_array_equal(counts, [2])
            np.testing.assert_array_equal(valid, [True, False])
            np.testing.assert_allclose(values, np.log([[2, 4], [3, 5]]) * [[1], [-1]])
            np.testing.assert_array_equal(batch(IMMEDIATE)[2], batch(SHUFFLED)[2][::-1])
            for mode in [IMMEDIATE, SHUFFLED, TURN]:
                out = train_policy(root, root, epochs=2, method=MEAN, auxiliary_mode=mode)
                model = json.loads((out / "best.json").read_text())
                self.assertNotIn("auxiliary", model)
                self.assertEqual(len(parameters(model)), 7)
                self.assertEqual(model["layers"][-1]["outputs"], 1)
            changes["indices"] = [2, 2]
            (root / "train.transitions.jsonl").write_text(json.dumps({"hash": "0", "steps": {"2": changes}}))
            with self.assertRaisesRegex(ValueError, "Invalid candidate"):
                batch(IMMEDIATE)
