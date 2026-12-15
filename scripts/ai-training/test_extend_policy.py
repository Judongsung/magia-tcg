import contextlib
import io
import json
import tempfile
import unittest
from pathlib import Path

from extend_policy import active_decisions, extend_inputs, input_scale, train_extension
from policy_data import parameters
from samples import CLIP, SPLITS
from train_policy import Decisions, ENTRY_VERSION, MANA_VERSION, TARGET_BRANCH_VERSION, TURN_DAMAGE_VERSION

import numpy as np


class ExtensionTests(unittest.TestCase):
    def test_nonzero_rms_keeps_rare_stats_distinct_and_preserves_zero(self):
        values = np.zeros((1000, 3), dtype=np.int8)
        values[0] = [9, 0, 1]
        values[1] = [10, 0, 0]
        scaled = np.clip(values * input_scale(values), -CLIP, CLIP)
        self.assertLess(scaled[0, 0], scaled[1, 0])
        self.assertEqual(scaled[0, 2], 1)
        self.assertTrue(np.isfinite(scaled).all())
        np.testing.assert_array_equal(scaled[2:], 0)

    def test_invalid_seed_fails_before_reading_files(self):
        with self.assertRaisesRegex(ValueError, "Batch seed"):
            train_extension(None, None, seed=-1)

    def test_active_subset_retains_other_choices_and_resets_offsets(self):
        data = Decisions(np.array([[1, 0], [2, 0], [3, 0], [4, 1], [5, 0]]),
                         np.array([2, 3]), np.array([1, 2]), np.array([0, 2]),
                         np.array([2., 1.]), np.array([0, 0, 0, 1, 0]))
        subset = active_decisions(data, 1)
        np.testing.assert_array_equal(subset.x, data.x[2:])
        np.testing.assert_array_equal(subset.counts, [3])
        np.testing.assert_array_equal(subset.starts, [0])
        np.testing.assert_array_equal(subset.groups, [0, 1, 0])
        np.testing.assert_array_equal(subset.selected, [2])
        with self.assertRaisesRegex(ValueError, "No decisions"):
            active_decisions(data, 2)

    def test_only_added_weights_change_and_zero_preserves_original(self):
        with tempfile.TemporaryDirectory() as tmp, contextlib.redirect_stdout(io.StringIO()):
            path = Path(tmp)
            model = dict(modelVersion=1, featureVersion=TURN_DAMAGE_VERSION, columns=["base"],
                         mean=[0.], inverseStd=[1.], clip=CLIP, context=dict(method="mean", weights=[0.2]),
                         layers=[dict(weights=[1.], bias=[1.], inputs=1, outputs=1, activation=activation)
                                 for activation in ["relu", "relu", "linear"]])
            manifest = dict(version=MANA_VERSION, columns=["base", "added"], splits={})
            for i, name in enumerate(SPLITS):
                labels = [[2, 1, 1, 1, 0, [0, 1]], [2, 0, 2, 2, 1, [0, 1]]]
                record = dict(seed=i, hash=str(i), labels=labels)
                (path / (name + ".jsonl")).write_text(json.dumps(record), encoding="utf-8")
                np.array([[0, 0], [0, 1], [1, 0], [0, 0]], dtype=np.int8).tofile(path / (name + ".bin"))
                manifest["splits"][name] = dict(games=1, decisions=2, candidates=4)
            (path / "manifest.json").write_text(json.dumps(manifest), encoding="utf-8")
            checkpoint = path / "parent.json"
            checkpoint.write_text(json.dumps(model), encoding="utf-8")
            folder = train_extension(path, checkpoint, output=path)
            result = json.loads((folder / "best.json").read_text(encoding="utf-8"))
            before, after = parameters(model), parameters(result)
            self.assertEqual(result["mean"], [0., 0.])
            self.assertGreater(after[0][-1, 0], 0)
            np.testing.assert_array_equal(after[0][:-1], before[0])
            for a, b in zip(before[1:], after[1:], strict=True):
                np.testing.assert_array_equal(a, b)
            entry = {**manifest, "version": ENTRY_VERSION}
            parent = {**model, "featureVersion": TARGET_BRANCH_VERSION}
            expanded, _ = extend_inputs(parent, entry)
            np.testing.assert_array_equal(expanded[0], [[1.], [0.]])
            # v6 and v7 have the same width but interpret targeted effects differently.
            with self.assertRaises(ValueError):
                extend_inputs({**parent, "featureVersion": MANA_VERSION}, entry)
            with self.assertRaises(ValueError):
                extend_inputs({**model, "featureVersion": TURN_DAMAGE_VERSION - 1}, manifest)
            with self.assertRaises(ValueError):
                extend_inputs(model, {**manifest, "columns": ["added", "base"]})
