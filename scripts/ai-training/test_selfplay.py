import unittest

from audit_values import decision, interval, matched, summarize
from improve_policy import LOSS_VARIANTS, batch_input, gain_weights, improvement_loss, measure, train, width_rows
from pooling import INDEPENDENT
from selfplay_values import compact_game, samples, score_branches
import numpy as np


class AuditTests(unittest.TestCase):
    def branch(self):
        return dict(predicted=[[.2, .8], [.4, .6]], terminal=[[False, False], [False, False]],
                    same=[[0, 1], [0, 1]], independent=[[1, 0], [1, .5]],
                    seeds=[1, 2], fresh=[3, 4], actions=[{}, {}])

    def test_same_world_agreement_does_not_imply_better_independent_results(self):
        row = decision(self.branch())
        result = summarize([row])
        self.assertEqual(result["sameSeeds"]["correct"], 1)
        self.assertEqual(result["independent"]["wrong"], 1)
        self.assertEqual(result["gain"], -.75)
        self.assertEqual(result["directGain"], -.75)
        self.assertEqual(result["sameGain"], 1)
        self.assertAlmostEqual(result["expectedGain"], .4)
        self.assertAlmostEqual(result["brier"], .1)

    def test_terminal_and_tied_moves_do_not_inflate_ranking_accuracy(self):
        branch = self.branch()
        branch["predicted"] = branch["same"] = [[0, 1], [1, 0]]
        branch["terminal"] = [[True, True], [True, True]]
        row = decision(branch)
        result = summarize([row])
        self.assertEqual(result["changed"], 0)
        self.assertIsNone(result["brier"])
        self.assertEqual(result["sameSeeds"]["actualTie"], 1)
        self.assertEqual(result["independent"]["estimateTie"], 1)
        self.assertEqual(interval([{1: [row, row]}]), [[0, 0], [0, 0], [0, 0]])
        branch["same"] = [[1, 1], [1, 0]]
        with self.assertRaisesRegex(ValueError, "Invalid paired"):
            decision(branch)

    def test_seed_comparison_never_uses_the_selection_worlds_as_test_labels(self):
        branch = self.branch()
        branch.update(newEstimates=[[.8, .2], [.7, .3]], newTerminal=branch["terminal"])
        branch["fresh"].append(5)
        branch["independent"].append([0, 1])
        old, new = matched(branch)
        self.assertEqual(old["gain"], 1)
        self.assertEqual(new["gain"], 0)
        np.testing.assert_array_equal(old["actual"], new["actual"])
        self.assertEqual(new["independentCount"], 2)


class ImprovementTests(unittest.TestCase):
    def test_width_changes_only_the_labels_and_preserves_candidate_order(self):
        row = dict(groups=[0, 1, 2], indices=[2, 0, 1], rows=[1, 2, 3], scores=[0, 1, 2], q=[.5, .2, .8])
        small = width_rows({"train": [row]}, 2)["train"][0]
        self.assertEqual(small, dict(row, indices=[2, 0], q=[.5, .2]))
        self.assertEqual(width_rows({"train": [row]}, 8)["train"][0], row)
        self.assertEqual(row["indices"], [2, 0, 1])
        with self.assertRaisesRegex(ValueError, "one outcome"):
            width_rows({"train": [dict(row, indices=[2, 2, 1])]}, 2)

    def test_compact_features_preserve_terminal_and_predicted_values(self):
        game = compact_game('{"branches":[{"outcomes":[[[0.0], 1],[-1, [0.0]]]}]}')
        score_branches([game], [np.ones((1, 1)), np.zeros(1)], (np.zeros(1), np.ones(1)))
        np.testing.assert_allclose(game["branches"][0]["q"], [-.5, .5])

    def test_extra_terminal_actions_do_not_change_the_recorded_values(self):
        params = [np.ones((1, 1), np.float32), np.zeros(1, np.float32)]
        scaler = np.zeros(1, np.float32), np.ones(1, np.float32)
        worlds = [[[x], [x + .3]] for x in (-.7, .1, .6, .2)]
        original = {"outcomes": worlds}
        expanded = {"outcomes": [world + [1] for world in worlds]}
        same = {"outcomes": worlds}
        score_branches([{"branches": [original]}], params, scaler)
        score_branches([{"branches": [expanded, same]}], params, scaler, prefix=2)
        np.testing.assert_array_equal(original["q"], expanded["q"][:2])
        np.testing.assert_array_equal(original["q"], same["q"])
        self.assertEqual(expanded["q"][2], 1)

    def test_adoption_respects_decision_boundaries_ties_and_unevaluated_moves(self):
        rows = [
            dict(groups=[0, 1, 2], indices=[0, 1, 2], rows=[1, 2, 3], scores=[3, 1, 0], q=[0, .5, .5]),
            dict(groups=[0, 1, 2], indices=[0, 1], rows=[0, 1, 2], scores=[2, 1, 0], q=[0, .4]),
            dict(groups=[0, 1], indices=[0, 1], rows=[0, 1], scores=[2, 1], q=[0, .1]),
        ]
        batch = batch_input(rows, (np.zeros(1), np.ones(1)))
        result = measure([np.ones((1, 1)), np.zeros(1)], batch, INDEPENDENT, dict(beta=9))
        self.assertEqual((result["highGain"], result["adopted"]), (2, 1))
        self.assertEqual((result["outside"], result["changed"]), (1, 3))

    def test_beta_only_changes_the_target_distribution(self):
        prior = np.array([1., 0., 2.])
        scores = np.array([.5, .5, 2.])
        args = (scores, prior, np.array([3]), np.array([0, 1]), np.array([2]), np.array([0., .2]))
        default = improvement_loss(*args)
        baseline = improvement_loss(*args, beta=3)
        stronger = improvement_loss(*args, beta=9)

        for actual, expected in zip(default, baseline):
            np.testing.assert_array_equal(actual, expected)
        for actual, expected in zip(stronger[2:], baseline[2:]):
            np.testing.assert_array_equal(actual, expected)
        self.assertAlmostEqual(stronger[1][2], baseline[1][2])
        self.assertGreater(baseline[1][1], 0)
        self.assertLess(stronger[1][1], 0)

    def test_invalid_beta_rejected_before_reading_training_data(self):
        for beta in (-1, np.inf, np.nan):
            with self.assertRaisesRegex(ValueError, "beta"):
                train(None, beta=beta)

    def test_gain_uses_prior_move_and_caps_extremes_before_global_normalization(self):
        def row(q):
            return {"q": q, "indices": [1, 0], "scores": [-1, 2]}

        weights, stats = gain_weights([row([1, -1]), row([0, .2]), row([-1, 1])])
        np.testing.assert_allclose(weights, np.array([1, 2, 4]) * 3 / 7, rtol=1e-6)
        self.assertEqual((stats["boosted"], stats["capped"]), (2, 1))
        np.testing.assert_array_equal(gain_weights([row([.1, .1])])[0], [1])
        with self.assertRaisesRegex(ValueError, "prior move"):
            gain_weights([dict(row([0, .2]), indices=[0, 1])])

    def test_soft_policy_and_regret_gradient_with_partial_action_sets(self):
        prior = np.array([-1.0, -0.4, -0.6, 0.1, 0.2])
        scores = np.array([0.1, -0.1, 0.4, -0.2, 0.2])
        sizes = np.array([3, 2])
        selected = np.array([2, 0, 3, 4])
        lengths = np.array([2, 2])
        q = np.array([0.4, -0.5, 1.0, -1.0])

        cases = [(None, {}), (np.array([.5, 1.5]), dict(beta=3))]
        for anchor, regret in LOSS_VARIANTS.values():
            cases.append((np.array([.5, 1.5]), dict(beta=9, anchor=anchor, regret=regret)))
        for weights, objective in cases:
            def loss(x):
                return improvement_loss(x, prior, sizes, selected, lengths, q, weights, **objective)

            _, gradient, _, _ = loss(scores)
            epsilon = 1e-6
            for i in range(len(scores)):
                direction = np.eye(len(scores))[i] * epsilon
                numeric = (loss(scores + direction)[0].mean() - loss(scores - direction)[0].mean()) / (2 * epsilon)
                self.assertAlmostEqual(gradient[i], numeric, places=7)
            self.assertAlmostEqual(sum(gradient[:3]), 0)
            self.assertAlmostEqual(sum(gradient[3:]), 0)

    def test_anchor_and_regret_act_on_separate_terms(self):
        args = (np.array([.4, .1, .6]), np.array([.2, -.1, .9]), np.array([3]),
                np.array([0, 1]), np.array([2]), np.array([-.1, .3]))
        a, b, c, d = [improvement_loss(*args, beta=9, anchor=anchor, regret=regret)
                      for anchor, regret in LOSS_VARIANTS.values()]
        np.testing.assert_allclose(b[0] - a[0], -.2 * a[3])
        np.testing.assert_allclose(c[0] - a[0], 9 * a[2])
        np.testing.assert_allclose(d[1] - b[1], c[1] - a[1])
        self.assertEqual(a[1][2], c[1][2])
        self.assertAlmostEqual(b[1][2], a[1][2] / 5)

    def test_equal_values_do_not_create_an_action_preference(self):
        prior = np.array([0.4, -0.8, 1.2])
        loss, gradient, regret, _ = improvement_loss(prior, prior, np.array([3]), np.array([1, 2]),
                                                     np.array([2]), np.array([0.2, 0.2]))
        np.testing.assert_allclose(gradient, 0, atol=1e-12)
        np.testing.assert_allclose(loss, 0, atol=1e-12)
        np.testing.assert_allclose(regret, 0)

    def test_terminal_values_and_predictions_keep_the_owners_sign(self):
        branch = {"outcomes": [[-1, 0, 1], [[0.0], [np.log(3)], -1]]}
        score_branches([{"branches": [branch]}], [np.ones((1, 1)), np.zeros(1)], (np.zeros(1), np.ones(1)))
        np.testing.assert_allclose(branch["q"], [-0.5, .25, 0], atol=1e-6)
        with self.assertRaisesRegex(ValueError, "terminal reward"):
            score_branches([{"branches": [{"outcomes": [[2]]}]}], [], None)

    def test_each_game_has_equal_weight_and_draw_is_neutral(self):
        row = {"features": [0], "reward": 0, "turn": 1}
        sample = samples([{"seed": 1, "samples": [row]}, {"seed": 2, "samples": [row, row, row]}])
        np.testing.assert_allclose(sample.y, 0.5)
        self.assertAlmostEqual(sample.weights[0], sample.weights[1:].sum(), places=6)
