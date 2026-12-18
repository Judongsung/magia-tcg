import unittest

import numpy as np

from action_feedback import feedback_loss, winning_set_loss
from train_policy import grouped_loss


class ActionFeedbackTests(unittest.TestCase):
    def test_winning_set_gradient_and_permutation(self):
        z = np.array([2., -1., 7., 0., 1.5])
        loss, gradient = winning_set_loss(z, [0, 1], [3, 4])
        for i, step in enumerate(np.eye(len(z)) * 1e-5):
            plus = winning_set_loss(z + step, [0, 1], [3, 4])[0]
            minus = winning_set_loss(z - step, [0, 1], [3, 4])[0]
            self.assertAlmostEqual((plus - minus) / 2e-5, gradient[i], places=7)
        self.assertEqual(gradient[2], 0.)
        z[2] = -5000.
        other, reversed_grad = winning_set_loss(z[::-1], [3, 4], [0, 1])
        self.assertAlmostEqual(loss, other)
        np.testing.assert_allclose(gradient, reversed_grad[::-1])

    def test_single_winner_matches_imitation(self):
        for z in (np.array([1., 2., 3.]), np.array([1000., -500., 0.])):
            loss, gradient = winning_set_loss(z, [1], [0, 2])
            ce, delta = grouped_loss(z, np.array([3]), np.array([0]), np.array([1]))
            self.assertAlmostEqual(loss, ce[0])
            np.testing.assert_allclose(gradient, delta)

    def test_no_contrast_and_conflicting_labels(self):
        for w, b in (([], []), ([0, 1], []), ([], [0])):
            loss, gradient = winning_set_loss([2., 1.], w, b)
            self.assertEqual(loss, 0.)
            np.testing.assert_array_equal(gradient, [0., 0.])
        for w, b in (([0], [0]), ([0, 0], [1]), ([1], [-1]), ([0], [2])):
            with self.assertRaises(ValueError):
                winning_set_loss([2., 1.], w, b)

    def test_gradient_and_permutation(self):
        scores = np.array([1.4, -2., .1, 1., 3.])
        for rank in (True, False):
            def evaluate(x):
                return feedback_loss(x, 0, [1, 4], rank=rank)

            loss, grad = evaluate(scores)
            for i, step in enumerate(np.eye(5) * 1e-5):
                numeric = (evaluate(scores + step)[0] - evaluate(scores - step)[0]) / 2e-5
                self.assertAlmostEqual(numeric, grad[i], places=7)
            self.assertAlmostEqual(grad.sum(), 0.)
            other, reversed_grad = feedback_loss(scores[::-1], 4, [0, 3], rank=rank)
            self.assertAlmostEqual(loss, other)
            np.testing.assert_allclose(grad, reversed_grad[::-1])
            singles = [feedback_loss(scores, 0, [b], rank=rank) for b in (1, 4)]
            self.assertAlmostEqual(loss, np.mean([s[0] for s in singles]))
            np.testing.assert_allclose(grad, np.mean([s[1] for s in singles], axis=0))

    def test_binary_is_imitation_even_at_extreme_scores(self):
        for scores in ([0., 0.], [-900., 1000.], [1000., -900.], [2., 1.]):
            z = np.array(scores, np.float32)
            ce, delta = grouped_loss(z, np.array([2]), np.array([0]), np.array([0]))
            for rank in (True, False):
                loss, gradient = feedback_loss(z, 0, [1], rank=rank)
                self.assertAlmostEqual(loss, ce[0], places=6)
                np.testing.assert_allclose(gradient, delta, atol=1e-6)

    def test_unknowns_receive_no_direct_ranking_gradient(self):
        z = np.array([2., 1., 3.])
        _, rank = feedback_loss(z, 0, [1], rank=True)
        _, negative = feedback_loss(z, 0, [1], rank=False)
        self.assertEqual(rank[2], 0.)
        self.assertLess(negative[2], 0.)
        self.assertAlmostEqual(negative[1], np.exp(1.) / np.exp(z).sum())

    def test_invalid_labels(self):
        for bad in ([], [0], [2, 2], [-1], [3], [1.5]):
            with self.assertRaises(ValueError):
                feedback_loss(np.zeros(3), 0, bad, rank=False)

    def test_numpy_indices_and_nonfinite_scores(self):
        for rank in (True, False):
            loss, grad = feedback_loss([1, 0, 1], 0, np.array([1, 2]), rank=rank)
            self.assertTrue(np.isfinite(loss))
            self.assertGreater(grad[1], 0.)
            with self.assertRaises(ValueError):
                feedback_loss([0, np.nan], 0, [1], rank=rank)
