import unittest

import numpy as np

from entity_encoder import WIDTH, attention, read_edges, readout, token_mlp, zone_count
from policy_attention import attend, bucketed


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

    def test_relation_bias_gradient_with_overlapping_edges(self):
        edges = [np.array([[0, 1, 0], [0, 1, 1], [1, 0, 0]]), np.empty((0, 3), int)]
        baseline = attention(self.x, self.lengths, self.params)[0]
        self.params.append(np.zeros((2, 2)))
        mixed = attention(self.x, self.lengths, self.params, edges)[0]
        np.testing.assert_array_equal(mixed, baseline)
        self.params[-1][:] = self.rng.normal(size=(2, 2))
        mixed = attention(self.x, self.lengths, self.params, edges)[0]
        np.testing.assert_array_equal(mixed[2:], baseline[2:])
        self.assertFalse(np.allclose(mixed[:2], baseline[:2]))
        self.check_gradients(lambda x, n, p: attention(x, n, p, edges))

    def test_relation_indices_survive_sort_and_padding(self):
        lengths = np.array([5, 1, 3, 4, 1])
        x = self.rng.normal(size=(lengths.sum(), 64))
        edges = [np.array([[0, size - 1, i % 2]]) for i, size in enumerate(lengths)]
        args = (x, x, x, lengths, lengths, 4, (edges, self.rng.normal(size=(2, 4))))
        y, full = attend(*args)
        actual, backward = bucketed(*args, bucket_size=2)
        np.testing.assert_allclose(actual, y)
        upstream = self.rng.normal(size=x.shape)
        for a, b in zip(full(upstream), backward(upstream), strict=True):
            np.testing.assert_allclose(a, b, atol=1e-12)

    def test_edges_must_reference_local_entities_and_known_types(self):
        for edges in (None, [[-1, 0, 0]], [[0, 2, 0]], [[0, 1, 1]], [[0, 1.5, 0]]):
            with self.assertRaises(ValueError):
                read_edges({"edges": edges}, 2, ["aura"])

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

    def test_piles_and_selected_target_share_gradients(self):
        shared = zone_count(["enemyPile"])
        self.assertEqual(shared, 7)
        edges = np.array([[3, 0, .5], [3, 1, .5], [6, 2, 1], [shared + 2, 0, 1]], np.float32)
        _, gather, scatter = readout([(self.x, edges, 2)], shared)
        values = gather(self.x).reshape(2, shared + 3, WIDTH)
        np.testing.assert_array_equal(values[1, 3], self.x[:2].mean(axis=0))
        np.testing.assert_array_equal(values[:, 4:6], 0)
        np.testing.assert_array_equal(values[0, 6], self.x[2])
        np.testing.assert_array_equal(values[0, -1], self.x[0])
        delta = self.rng.normal(size=values.shape).reshape(2, -1)
        self.assertAlmostEqual((delta * gather(self.x)).sum(), (scatter(delta) * self.x).sum())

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
