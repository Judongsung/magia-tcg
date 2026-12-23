import unittest

import numpy as np

from policy_transfer import copy_rows
from zone_pooling import pool


class ZonePoolingTest(unittest.TestCase):
    def test_residual_is_identity_then_learns_attention(self):
        rng = np.random.default_rng(55)
        tokens = rng.normal(size=(4, 8))
        groups = np.array([0, 0, 0, 1])
        ids = np.arange(4)
        means = np.stack((tokens[:3].mean(axis=0), tokens[-1], np.zeros(8)))
        queries = rng.normal(size=means.shape)
        output = np.zeros((11, 8))
        delta = rng.normal(size=means.shape)
        actual, back = pool(tokens, groups, ids, means, queries, output, 2)
        np.testing.assert_array_equal(actual, means)
        dm, dx, (dq, dw) = back(delta)
        np.testing.assert_array_equal(dm, delta)
        np.testing.assert_array_equal(dx, 0)
        np.testing.assert_array_equal(dq, 0)
        self.assertGreater(np.linalg.norm(dw), 0)
        output -= .01 * dw
        result, back = pool(tokens, groups, ids, means, queries, output, 2)
        np.testing.assert_array_equal(result[-1], 0)
        dm, dx, (dq, dw) = back(delta)
        self.assertGreater(np.linalg.norm(dq[0]), 0)
        np.testing.assert_array_equal(dq[-1], 0)

        def loss():
            return np.sum(pool(tokens, groups, ids, means, queries, output, 2)[0] * delta)

        for param, grad in [(tokens, dx), (means, dm), (queries, dq), (output, dw)]:
            direction = rng.normal(size=param.shape)
            eps = 1e-6
            previous = param.copy()
            param[:] = previous + direction * eps
            plus = loss()
            param[:] = previous - direction * eps
            minus = loss()
            param[:] = previous
            self.assertAlmostEqual((plus - minus) / (2 * eps), np.sum(direction * grad), places=6)

    def test_transfer_maps_relation_names_before_spatial_offsets(self):
        target = np.ones((3, 2))
        source = dict(types=["relative.0", "copyOf"], weights=[3, 4, 1, 2])
        self.assertEqual(copy_rows(target, ["copyOf", "effectSource", "relative.0"], source, "types"), 2)
        np.testing.assert_array_equal(target, [[1, 2], [0, 0], [3, 4]])
        with self.assertRaisesRegex(ValueError, "Duplicate"):
            copy_rows(target, ["copyOf", "copyOf", "relative.0"], source, "types")
