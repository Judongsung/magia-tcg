import unittest

from aggregate_policy import BASE_BATCH, EXTRA_BATCH, aggregate, aggregate_batch
from train_policy import Decisions, ranges

import numpy as np


class AggregateTests(unittest.TestCase):
    def test_invalid_batch_seed_is_rejected_before_loading_games(self):
        for seed in (-1, 1.5, True):
            with self.assertRaisesRegex(ValueError, "Batch seed"):
                aggregate(None, seed=seed)

    def test_labels_and_groups_remain_local_when_combining_different_trajectory_lengths(self):
        def samples(size):
            count = np.array([size])

            return Decisions(np.arange(size, dtype=np.int8)[:, None], count, np.array([size - 1]),
                             ranges(count), np.ones(1), np.zeros(size, dtype=np.int32))

        scaler = np.zeros(1), np.ones(1)
        x, counts, correct, groups, weights = aggregate_batch(samples(2), samples(3), scaler, np.random.default_rng(7))
        np.testing.assert_array_equal(counts, [2] * BASE_BATCH + [3] * EXTRA_BATCH)
        np.testing.assert_array_equal(correct, np.cumsum(counts) - 1)
        np.testing.assert_array_equal(x[correct, 0], counts - 1)
        np.testing.assert_array_equal(groups, np.zeros(len(x)))
        self.assertEqual(weights[:BASE_BATCH].sum(), 3 * weights[BASE_BATCH:].sum())
