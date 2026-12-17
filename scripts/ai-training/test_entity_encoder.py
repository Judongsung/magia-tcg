import unittest

import numpy as np

from entity_encoder import WIDTH, attention, readout, token_mlp


class AttentionTest(unittest.TestCase):
    def setUp(self):
        self.rng = np.random.default_rng(29)
        self.x = self.rng.normal(size=(7, WIDTH))
        self.lengths = np.array([2, 5])
        self.params = [self.rng.normal(scale=0.1, size=shape) for shape in
                       [(WIDTH, WIDTH * 3), (WIDTH, WIDTH), (WIDTH, WIDTH * 2), (WIDTH * 2, WIDTH)]]

    def test_mask_and_permutation(self):
        y, back = attention(self.x, self.lengths, self.params)
        first, _ = attention(self.x[:2], np.array([2]), self.params)
        np.testing.assert_allclose(y[:2], first, atol=1e-12)
        grad, _ = back(np.vstack((first, np.zeros_like(y[2:]))))
        np.testing.assert_array_equal(grad[2:], 0)
        order = [1, 0, 5, 4, 2, 6, 3]
        shuffled, _ = attention(self.x[order], self.lengths, self.params)
        np.testing.assert_allclose(shuffled, y[order], atol=1e-12)

    def test_token_control(self):
        self.params = self.params[2:] + [self.rng.normal(scale=0.1, size=p.shape) for p in self.params[2:]]
        y, _ = token_mlp(self.x, self.lengths, self.params)
        changed = self.x.copy()
        changed[0] += self.rng.normal(size=WIDTH)
        result, _ = token_mlp(changed, self.lengths, self.params)
        np.testing.assert_array_equal(result[1:], y[1:])
        self.check_gradients(token_mlp)

    def test_all_attention_gradients(self):
        self.check_gradients(attention)

    def check_gradients(self, transform):
        y, back = transform(self.x, self.lengths, self.params)
        upstream = self.rng.normal(size=y.shape)
        dx, grads = back(upstream)

        def value():
            return (transform(self.x, self.lengths, self.params)[0] * upstream).sum()

        step = 1e-6
        for parameter, grad in zip([self.x, *self.params], [dx, *grads], strict=True):
            direction = self.rng.normal(size=parameter.shape)
            direction /= np.linalg.norm(direction)
            parameter += step * direction
            plus = value()
            parameter -= 2 * step * direction
            minus = value()
            parameter += step * direction
            self.assertAlmostEqual((plus - minus) / (2 * step), (grad * direction).sum(), places=6)

    def test_shared_tokens_and_empty_roles(self):
        edges = np.array([[0, 0, 1], [1, 1, 1], [3, 0, 1], [5, 0, .5], [5, 1, .5]], np.float32)
        items = [(self.x[:2], edges, 2), (self.x[2:], edges, 1)]
        _, gather, scatter = readout(items)
        read = gather(self.x)
        np.testing.assert_array_equal(read[:, 2 * WIDTH:3 * WIDTH], 0)
        np.testing.assert_array_equal(read[1, 3 * WIDTH:], 0)
        np.testing.assert_array_equal(read[2, -WIDTH:], self.x[2:4].mean(axis=0))
        d = self.rng.normal(size=read.shape)
        self.assertAlmostEqual((d * read).sum(), (self.x * scatter(d)).sum())
