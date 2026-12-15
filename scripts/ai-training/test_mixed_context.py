import unittest

from train_policy import Decisions, ranges
from refine_policy import CHECK_INTERVAL, comparison_batch, mixed_step, refine
from network import Adam, ModelSpec, initialize
from pooling import MEAN, SOURCE_MEAN, SOURCE_MAX, add_context
import numpy as np


class MixedContextTests(unittest.TestCase):
    def test_step_limit_ends_on_a_validation_checkpoint(self):
        for steps in (0, -CHECK_INTERVAL, CHECK_INTERVAL + 1):
            with self.assertRaisesRegex(ValueError, "positive multiple"):
                refine(None, steps=steps)

    def test_compared_logits_are_gathered_from_whole_decisions(self):
        counts = np.array([4, 2, 3])
        data = Decisions(np.arange(9, dtype=np.int8)[:, None], counts, np.zeros(3, dtype=int),
                         ranges(counts), np.ones(3, dtype=np.float32), np.array([0, 0, 2, 3, 0, 1, 0, 1, 1]))
        edges = np.array([[2, 1, 2], [0, 0, 1], [0, 0, 3]])
        scaler = np.zeros(1, dtype=np.float32), np.ones(1, dtype=np.float32)
        x, sizes, starts, groups, positions = comparison_batch(data, scaler, edges)
        np.testing.assert_array_equal(sizes, [4, 3])
        np.testing.assert_array_equal(starts, [0, 4])
        np.testing.assert_array_equal(x[:, 0], [0, 1, 2, 3, 6, 7, 8])
        np.testing.assert_array_equal(groups, [0, 0, 2, 3, 0, 1, 1])
        np.testing.assert_array_equal(x[positions, 0], [7, 8, 0, 1, 0, 3])
        preferences = edges, np.array([.8, .5, .9]), np.array([.2, .3, .5])
        for mode in (MEAN, SOURCE_MEAN, SOURCE_MAX):
            rng = np.random.default_rng(120)
            params = initialize(1, ModelSpec(mode, (4, 2), .0001), rng)
            add_context(params, mode, 0)
            original = params[-1].copy()
            mixed_step(params, Adam(params, .0001), np.array([0, 1]), data, scaler, preferences, rng, mode)
            self.assertTrue(all(np.isfinite(v).all() for v in params))
            self.assertTrue(np.any(original != params[-1]))


if __name__ == "__main__":
    unittest.main()
