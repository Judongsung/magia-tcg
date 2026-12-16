import unittest

import numpy as np
from card_encoder import BEFORE, METHODS, project


class CardEncoderTest(unittest.TestCase):
    def setUp(self):
        # Two cards in the first role, another role in the same candidate,
        # then one card in the second candidate and none in the last.
        self.batch = (np.array([[1., 0], [0, 1], [1, 1], [0, 1]]), np.array([0, 0, 1, 2]),
                      np.array([2, 1, 1]), np.array([0, 1, 0]), np.array([0, 0, 1]), 3)
        self.params = [np.array([[1., -2.], [-2., 1.]]), np.array([.1, .2]),
                       np.array([[[1., 2.], [3., 1.]], [[2., 1.], [-1., 3.]]])]

    def test_different_card_distributions(self):
        x, *other = self.batch
        similar = x.copy()
        similar[:2] = .5
        for method in METHODS:
            result, _ = project(self.params, self.batch, method)
            alternative, _ = project(self.params, (similar, *other), method)
            permuted, _ = project(self.params, (x[[1, 0, 2, 3]], *other), method)
            np.testing.assert_allclose(result, permuted)
            np.testing.assert_array_equal(result[-1], 0)
            self.assertEqual(np.array_equal(result, alternative), method == BEFORE)

    def test_duplicate_offsets_in_a_partial_batch(self):
        rng = np.random.default_rng(35)
        params = [rng.normal(size=s).astype(np.float32) for s in [(113, 16), (16,), (1, 16, 64)]]
        n = 73
        x = np.tile(rng.normal(size=(2, 113)).astype(np.float32), (n, 1))
        batch = (x, np.repeat(np.arange(n), 2), np.full(n, 2), np.zeros(n, int), np.arange(n), n)
        for method in METHODS:
            offsets, _ = project(params, batch, method, evaluating=True)
            np.testing.assert_array_equal(offsets, np.tile(offsets[0], (n, 1)))

    def test_empty_selection(self):
        batch = (*(a[:0] for a in self.batch[:-1]), 3)
        for method in METHODS:
            output, backward = project(self.params, batch, method)
            np.testing.assert_array_equal(output, 0)
            for gradient in backward(np.ones_like(output)):
                np.testing.assert_array_equal(gradient, 0)

    def test_gradient(self):
        rng = np.random.default_rng(502)
        delta = rng.normal(size=(3, 2))
        self.params[1][0] = 1.3  # activate both roles without hitting a ReLU boundary
        epsilon = 1e-6
        for method in METHODS:
            _, backward = project(self.params, self.batch, method)
            for param, gradient in zip(self.params, backward(delta), strict=True):
                for idx in np.ndindex(param.shape):
                    initial = param[idx]
                    param[idx] = initial + epsilon
                    plus = project(self.params, self.batch, method)[0]
                    param[idx] = initial - epsilon
                    minus = project(self.params, self.batch, method)[0]
                    param[idx] = initial
                    self.assertAlmostEqual(gradient[idx], np.sum((plus - minus) * delta) / (2 * epsilon), places=6)
