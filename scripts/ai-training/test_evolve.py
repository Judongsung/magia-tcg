import unittest

from evolve_policy import actions, breed, select
import numpy as np


class EvolutionTests(unittest.TestCase):
    def test_unmodified_anchor_and_duplicate_behaviors(self):
        hidden = np.array([[1, 0], [0, 1], [1, 0], [1, 1], [1, 2]], dtype=np.float32)
        data = hidden, np.array([.2, -.2, .2, .1, -.3]), np.array([0, 2])
        population = np.array([[1, -1], [2, -2], [-1, 1]], dtype=np.float32)
        choices, _ = actions(population, data)
        np.testing.assert_array_equal(choices, [[0, 2], [0, 2], [1, 4]])
        np.testing.assert_array_equal(select(population, data), population[[0, 2]])
        result, history = breed(population[0], data, np.random.default_rng(1))
        again, _ = breed(population[0], data, np.random.default_rng(1))
        np.testing.assert_array_equal(result, again)
        np.testing.assert_array_equal(result[0], population[0])
        self.assertTrue(history)


if __name__ == "__main__":
    unittest.main()
