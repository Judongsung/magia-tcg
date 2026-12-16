import json
import tempfile
import unittest
from pathlib import Path

from train_policy import Decisions, human_batches, imitation_batch, train_policy, POLICY_VERSION
from pooling import MEAN
from auxiliary import TURN
import numpy as np


class HumanMixTests(unittest.TestCase):
    def test_candidate_boundaries_and_loss_weights(self):
        data = Decisions(np.arange(5, dtype=np.int8)[:, None], np.array([2, 3]), np.array([1, 2]),
                         np.array([0, 2]), np.ones(2, np.float32), np.array([0, 1, 0, 0, 2]))
        scale = (np.zeros(1), np.ones(1))
        extra = (data, np.array([1, 0]), .1)
        _, counts, starts, targets, groups, weights = imitation_batch(data, np.array([0]), scale, extra)
        np.testing.assert_array_equal(counts, [2, 3, 2])
        np.testing.assert_array_equal(starts, [0, 2, 5])
        np.testing.assert_array_equal(targets, [1, 4, 6])
        np.testing.assert_array_equal(groups, [0, 1, 0, 0, 2, 0, 1])
        np.testing.assert_allclose(weights, [.9, .05, .05])

    def test_mixed_training_uses_only_training_split_and_preserves_teacher(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            human = root / "human"
            human.mkdir()
            manifest = {"version": POLICY_VERSION, "columns": ["cost"], "limit": 48, "splits": {},
                        "transitions": {"columns": ["health"], "candidates": 2}}

            def write(path, split, seed, values):
                game = {"seed": seed, "hash": str(seed), "labels": [[2, 1, 1, 1, 0, [0, 1]]]}
                (path / (split + ".jsonl")).write_text(json.dumps(game))
                np.array(values, np.int8).tofile(path / (split + ".bin"))
                return {"games": 1, "decisions": 1, "candidates": 2, "missing": 0}

            for seed, split in enumerate(("train", "validation", "test")):
                manifest["splits"][split] = write(root, split, seed, [1, 2])
                labels = {"indices": [0, 1], "outcomes": [[[0], [1]], [[1], [2]]]}
                record = {"hash": str(seed), "steps": {"1": labels}}
                (root / (split + ".transitions.jsonl")).write_text(json.dumps(record))
            (root / "manifest.json").write_text(json.dumps(manifest))
            human_manifest = {**manifest, "splits": {"train": write(human, "train", 4, [40, -10])}}
            (human / "manifest.json").write_text(json.dumps(human_manifest))

            def fit(source):
                out = train_policy(root, root, epochs=2, method=MEAN, auxiliary_mode=TURN, human_folder=source)
                return json.loads((out / "best.json").read_text())

            control, mixed = fit(None), fit(human)
            self.assertEqual(control["mean"], mixed["mean"])
            self.assertEqual(control["inverseStd"], mixed["inverseStd"])
            self.assertNotEqual(control["layers"], mixed["layers"])
            self.assertEqual(control.keys(), mixed.keys())
            with self.assertRaisesRegex(ValueError, "strictly between"):
                next(human_batches(human, manifest, 1, set(), set(), {}, 0, 1))
            with self.assertRaisesRegex(ValueError, "Incompatible"):
                next(human_batches(human, {**manifest, "limit": 2}, .1, set(), set(), {}, 0, 1))
            write(human, "train", 0, [1, 2])
            with self.assertRaisesRegex(ValueError, "shared seed"):
                fit(human)
