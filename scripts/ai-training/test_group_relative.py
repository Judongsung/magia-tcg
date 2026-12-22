"""Tests for grouped on-policy returns. These do not require a GPU."""

import sys
import unittest
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).parent / "reinforcement"))
from strategies import estimator, GROUP_RELATIVE


def group(critic=None, trace=None):
    return estimator(dict(strategy=GROUP_RELATIVE, groupSize=4), critic, trace)


def game(strategy, winner, owners=(0, 1)):
    rows = []
    for i, owner in enumerate(owners):
        last = owner not in owners[i + 1:]
        score = 0 if winner is None else (1 if owner == winner else -1)
        rows.append(dict(owner=owner, terminal=last, reward=score if last else 0))
    strategy.add("self", rows, winner, [])


class GroupRelativeTests(unittest.TestCase):
    def test_leave_one_out_does_not_mix_sides_or_fixtures(self):
        strategy = group()
        for winner in (0, 0, 0, 1):
            game(strategy, winner)
            game(strategy, 1)
        for _ in range(4):
            game(strategy, None)
            game(strategy, 0)
        values, report = strategy.finish()
        np.testing.assert_allclose(values[:16].reshape(4, 4), [
            [2/3, -2/3, 0, 0], [2/3, -2/3, 0, 0], [2/3, -2/3, 0, 0], [-2, 2, 0, 0],
        ])
        self.assertTrue(np.all(values[16:] == 0))
        self.assertEqual((report["groups"], report["unanimousGroups"], report["signalDecisions"]), (4, 3, 8))

    def test_draws_variable_lengths_and_single_seat_follow_decision_order(self):
        strategy = group()
        for winner in (None, 1, 1, 1):
            game(strategy, winner, (1, 1) if winner is None else (1,))
            game(strategy, 0, ())
        values, _ = strategy.finish()
        np.testing.assert_allclose(values, [-1, -1, 1/3, 1/3, 1/3])

    def test_invalid_rewards_and_mixed_modes_are_rejected(self):
        for size in (None, 1, False, 2.5):
            with self.assertRaises(ValueError):
                estimator(dict(strategy=GROUP_RELATIVE, groupSize=size), None, None)
        with self.assertRaises(ValueError):
            estimator(dict(strategy=GROUP_RELATIVE), None, None)
        with self.assertRaises(ValueError):
            group("critic")
        with self.assertRaises(ValueError):
            group(trace=.5)
        with self.assertRaises(ValueError):
            estimator(dict(strategy="unknown"), None, None)
        with self.assertRaises(ValueError):
            group().add("self", [dict(owner=0, terminal=True, reward=-1)], 0, [])

    def test_incomplete_group_or_no_signal_cannot_update(self):
        strategy = group()
        for _ in range(7):
            game(strategy, 0)
        with self.assertRaisesRegex(ValueError, "Incomplete"):
            strategy.finish()
        game(strategy, 0)
        with self.assertRaisesRegex(ValueError, "No differing"):
            strategy.finish()
