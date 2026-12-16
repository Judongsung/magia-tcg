"""Ensure that choice supervision stays aligned with the original teacher decisions."""
import json
import tempfile
import unittest
from pathlib import Path

from choice_training import ARMS, PAIRS_PER_STEP, TARGETS, TIMING, read_preferences, sample_pairs
from train_policy import Decisions
import numpy as np


class ChoiceTrainingTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.folder = Path(temporary.name)
        labels = {"hash": "g", "seed": 44, "labels": [[3, 0, 2, 7, 1, [0, 0, 2]]]}
        (self.folder / "train.jsonl").write_text(json.dumps(labels))
        self.data = Decisions(np.array([[1], [2], [3]]), np.array([3]), np.array([0]), np.array([0]),
                              np.array([1.]), np.array([0, 0, 2]))
        self.row = dict(game="g", seed=44, step=7, decision=0, source="spell", ids=[0, 1, 2],
                        timingStudy=True, targetsStudy=True, timing=[0, 2], targets=[0, 1],
                        outcomes=[[1, 0, 0]] * 8, pairs=[[0, 1], [0, 2]])

    def load(self, *rows):
        file = self.folder / "pairs.jsonl"
        file.write_text("".join(json.dumps(row) + "\n" for row in rows))
        return read_preferences(file, self.folder, self.data)

    def test_distinct_tasks_and_constant_comparison_budget(self):
        pools = self.load(self.row)
        self.assertEqual(pools[TIMING], [(0, 0, 2, 1., 1.)])
        self.assertEqual(pools[TARGETS], [(0, 0, 1, 1., 1.)])
        for tasks in ARMS.values():
            if not tasks:
                continue
            edges, labels = sample_pairs(pools, tasks, {key: np.random.default_rng(4) for key in tasks})
            self.assertEqual(len(labels), PAIRS_PER_STEP)
            for key in tasks:
                self.assertEqual(sum(edges[:, 2] == pools[key][0][2]), PAIRS_PER_STEP // len(tasks))

    def test_mismatched_replay_or_invalid_cross_source_pair_fails(self):
        for bad in [dict(seed=33), dict(step=8), dict(ids=[0, 1, 3]), dict(targets=[0, 2]),
                    dict(pairs=[[0, 1]]), dict(outcomes=self.row["outcomes"][:4])]:
            with self.assertRaises(ValueError):
                self.load({**self.row, **bad})
        with self.assertRaises(ValueError):
            self.load(self.row, self.row)

    def test_two_sources_share_position_weight_and_identical_inputs_are_not_ranked(self):
        more = {**self.row, "source": "second"}
        pools = self.load(self.row, more)
        self.assertAlmostEqual(sum(v[-1] for v in pools[TIMING]), 1.)
        self.data.x[1] = self.data.x[0]
        pools = self.load(self.row)
        self.assertFalse(pools[TARGETS])
        self.assertEqual(len(pools[TIMING]), 1)
