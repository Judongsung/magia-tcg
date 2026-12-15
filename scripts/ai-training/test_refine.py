
import unittest

from refine_policy import compare, pairs, confirmed
import numpy as np


class PreferenceTests(unittest.TestCase):
    def test_advantage_weights_ties_and_soft_labels(self):
        row = {"features": [[1], [2], [3]], "outcomes": [[1, 0, 1], [1, 0, 0], [1, 1, 0], [1, 0, 0]]}
        row["outcomes"] *= 2
        row["pairs"] = [[0, 1], [0, 2]]
        x, y, w = pairs([row], {"mean": [0], "inverseStd": [1], "columns": ["x"], "clip": 8}, 4)
        np.testing.assert_array_equal(x[:, 0], [1, 2, 1, 3])
        np.testing.assert_allclose(y, [.875, .875])
        np.testing.assert_allclose(w, [.5, .5])
        with self.assertRaisesRegex(ValueError, "decisive"):
            pairs([{**row, "outcomes": [[1, 1, 1]], "pairs": []}], {}, 1)

    def test_direction_must_repeat_with_new_seeds(self):
        trial = np.array([[1, 0], [0, 0], [1, 1], [1, 1]])
        self.assertEqual(confirmed(np.vstack((trial, trial)), 4), [[0, 1]])
        self.assertEqual(confirmed(np.vstack((trial, 1 - trial)), 4), [])
        self.assertEqual(confirmed(trial, 4), [])
        with self.assertRaisesRegex(ValueError, "Incorrectly"):
            pairs([{"outcomes": trial, "pairs": [[0, 1]], "features": [[1], [2]]}], {}, 4)

    def test_pair_gradient_is_invariant_to_translation_and_matches_finite_difference(self):
        logits = np.array([3., -1., 0., 0.])
        y = np.array([.75, .25])
        w = np.array([.25, .75])
        loss, gradient = compare(logits, y, w)
        self.assertAlmostEqual(loss, compare(logits + 1234, y, w)[0])
        for i, offset in enumerate(np.eye(4) * 1e-5):
            derivative = (compare(logits + offset, y, w)[0] - compare(logits - offset, y, w)[0]) / 2e-5
            self.assertAlmostEqual(gradient[i, 0], derivative, places=6)


if __name__ == "__main__":
    unittest.main()
