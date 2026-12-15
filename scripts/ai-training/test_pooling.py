import unittest

import train  # Set single-threaded BLAS before NumPy loads.
from pooling import MEAN, SOURCE_MEAN, SOURCE_MAX, predict, gradients, pool
import numpy as np


class ContextTests(unittest.TestCase):
    def test_backward_matches_finite_differences(self):
        rng = np.random.default_rng(241)
        x = rng.uniform(.1, 1, (7, 3))
        counts, starts = np.array([4, 3]), np.array([0, 4])
        groups = np.array([0, 1, 0, 3, 0, 0, 2])
        delta = rng.normal(size=7)
        for method in (MEAN, SOURCE_MEAN, SOURCE_MAX):
            width = 8 if method == SOURCE_MAX else 4
            params = [rng.uniform(.1, 1, size) for size in [(3, 4), 4, (4, 2), 2, (2, 1), 1, (width, 2)]]

            def run():
                return predict(params, x, counts, starts, groups, method)
            cache, _ = run()
            for matrix, grad in zip(params, gradients(params, cache, delta[:, None], method, decay=0)):
                for index in np.ndindex(matrix.shape):
                    original = matrix[index]
                    matrix[index] = original + 1e-5
                    upper = run()[1] @ delta
                    matrix[index] = original - 1e-5
                    lower = run()[1] @ delta
                    matrix[index] = original
                    self.assertAlmostEqual(grad[index], (upper - lower) / 2e-5, places=6)

    def test_grouping_reordering_and_tied_maxima(self):
        hidden = np.array([[1., 4.], [3., 4.], [5., 2.], [99., 99.]])
        starts, counts = np.array([0, 3]), np.array([3, 1])
        groups = np.array([0, 0, 2, 0])
        for method, expected in [(MEAN, [3, 10/3]), (SOURCE_MEAN, [3.5, 3]), (SOURCE_MAX, [4, 3, 5, 4])]:
            ctx, back = pool(hidden, counts, starts, groups, method)
            np.testing.assert_allclose(ctx[0], expected)
            order = np.array([2, 0, 1, 3])
            other, _ = pool(hidden[order], counts, starts, groups[order], method)
            np.testing.assert_allclose(ctx, other)
            if method == SOURCE_MAX:
                g = back(np.array([[0, 0, 0, 1.], [0, 0, 0, 0]]))
                np.testing.assert_allclose(g[:, 1], [.5, .5, 0, 0])

    def test_unselected_candidate_receives_context_gradient(self):
        # An unselected action can still change the relative rank through a ReLU threshold.
        params = [np.ones((1, 1)), np.zeros(1), np.ones((1, 1)), np.array([-2.]),
                  np.ones((1, 1)), np.zeros(1), np.ones((1, 1))]
        x = np.array([[.1], [2.], [1.]])
        cache, _ = predict(params, x, np.array([3]), np.array([0]), None, MEAN)
        grads = gradients(params, cache, np.array([[-1.], [1.], [0.]]), MEAN, decay=0)
        self.assertAlmostEqual(grads[0][0, 0], 2 + 3.1/3)


if __name__ == "__main__":
    unittest.main()
