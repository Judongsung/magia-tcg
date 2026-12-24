import importlib.util
from pathlib import Path
import sys
import tempfile
import unittest

import numpy as np

sys.path.insert(0, str(Path(__file__).parent / "reinforcement"))


@unittest.skipUnless(importlib.util.find_spec("torch"), "Requires PyTorch")
class PairTest(unittest.TestCase):
    def test_reject_overlap_even_after_changing_hero_and_splitting_card_counts(self):
        from pairs.data import check_plan
        from optimizer import checksum

        with tempfile.TemporaryDirectory() as tmp:
            directory = Path(tmp)
            (directory / "policy.json").write_bytes(b"{}")
            roster = [dict(cards=[dict(cardId=i, count=2)]) for i in range(6)]
            fixtures = [dict(a=2*i, b=2*i+1, split=name, seed=i)
                        for i, name in enumerate(("train", "validation", "test"))]
            plan = dict(policy=checksum(directory / "policy.json"), roster=roster, temperature=.5,
                        phase="ppo-value", fixtures=fixtures, counts={f["split"]: {"small": 2} for f in fixtures})
            self.assertEqual(check_plan(directory, plan)["train"], 2)
            fixtures[-1]["seed"] = 0
            with self.assertRaisesRegex(ValueError, "seed"):
                check_plan(directory, plan)
            fixtures[-1]["seed"] = 2
            roster[-1] = dict(heroId="new", cards=[dict(cardId=1, count=1)] * 2)
            with self.assertRaisesRegex(ValueError, "composition"):
                check_plan(directory, plan)

    def test_residual_loss_and_offline_gain_with_nonuniform_logging(self):
        from pairs.estimate import conditional_second, contrasts, residual_error

        # Of ten draws, five choose A with one win, three B with two wins.
        # The other two outcomes must not be assigned to either action.
        prop = np.tile([.5, .3], (10, 1))
        arms = np.array([0] * 5 + [1] * 3 + [-1] * 2)
        y = np.array([1., 0, 0, 0, 0, 1, 0, 1, 0, 1])
        true = 2/3 - 1/5
        p = conditional_second(prop)
        np.testing.assert_allclose(p, .375)
        for baseline in (.1, .8):
            gaps = contrasts(y, baseline, arms, prop, -.25)
            self.assertAlmostEqual(gaps.mean(), true)
            self.assertAlmostEqual(contrasts(y, baseline, arms, prop, .2).mean(), true)
            y[8:] = 1 - y[8:]
            np.testing.assert_array_equal(contrasts(y, baseline, arms, prop, -.25), gaps)
            residual = residual_error(y[:8], baseline, arms[:8], p[:8], true)
            self.assertAlmostEqual(residual @ (arms[:8] - p[:8]), 0.)
        with self.assertRaises(ValueError):
            residual_error(y, .5, arms, p, true)

    def test_crossfit_never_splits_a_seed_or_uses_the_evaluation_partition(self):
        from pairs.model import folds

        seeds = np.repeat(np.arange(12), 3)
        train = seeds < 10
        coverage = np.zeros(len(train), int)
        for fit, held in folds(train, seeds):
            self.assertFalse(set(seeds[fit]) & set(seeds[held]))
            np.testing.assert_array_equal(fit | held, train)
            coverage += held
        np.testing.assert_array_equal(coverage, train)

    def test_swapping_actions_inverts_gap_and_identical_actions_cancel(self):
        from pairs.model import cpu_gap, HEAD, initialize

        rng = np.random.default_rng(7)
        params = initialize(6, HEAD, rng)
        x = rng.normal(size=(6, 6)).astype(np.float32)
        x[1] = x[0]
        delta = cpu_gap(params, x)
        np.testing.assert_allclose(delta, -cpu_gap(params, x.reshape(3, 2, 6)[:, ::-1].reshape(6, 6)), atol=1e-6)
        self.assertEqual(delta[0], 0.)

    def test_synthetic_action_effect_and_test_isolation(self):
        from parity import torch
        from pairs.fit import train
        from unittest.mock import patch

        rng = np.random.default_rng(15)
        n = 2000
        seeds = np.arange(n) // 4
        split = np.repeat(["train", "validation", "test"], [1600, 200, 200])
        states = rng.normal(size=(n, 4)).astype(np.float32)
        features = rng.normal(size=(n, 2, 4)).astype(np.float32)
        sign = rng.choice([-1, 1], size=n)
        features[:, 1, 0] = sign
        features[:, 0, 0] = -sign
        choice = rng.binomial(1, .4, size=n)
        outcome = (2 * choice - 1) * sign > 0
        meta = np.zeros((n, 9))
        meta[:, 0] = seeds
        meta[:, 5:] = np.column_stack((np.full(n, .6), np.full(n, .4), choice, outcome))
        with tempfile.TemporaryDirectory() as tmp, patch("pairs.estimate.RESAMPLES", 50):
            def run(name):
                path = Path(tmp) / name
                report = train(meta, states, features, seeds, split, {}, path, torch.device("cpu"), "cpu")
                with np.load(path / "test.npz") as result:
                    return report, result["gap"]
            first, gap = run("first")
            self.assertGreater(np.mean(gap * sign[split == "test"]), 0.)
            meta[split == "test", -1] = 1 - meta[split == "test", -1]
            second, other = run("second")
            self.assertEqual(first["bestEpoch"], second["bestEpoch"])
            np.testing.assert_array_equal(gap, other)
