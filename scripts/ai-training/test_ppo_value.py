import importlib.util
import sys
import tempfile
import unittest
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).parent / "reinforcement"))
from value_data import combine, targets, validate_match, validate_repeat
from network import backward, forward, initialize, sigmoid


class ValueTest(unittest.TestCase):
    def test_critic_checkpoint_restores_all_layers(self):
        from critic_checkpoint import load_critic, save_critic
        from network import ModelSpec

        rng = np.random.default_rng(42)
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp) / "critic.npz"
            for hidden in [(32,), (128, 64)]:
                params = initialize(5, ModelSpec("critic", hidden, 0.0003), rng)
                save_critic(path, params, np.zeros(5), np.ones(5), 2.)
                restored, *_ = load_critic(path)
                for actual, expected in zip(restored, params, strict=True):
                    np.testing.assert_array_equal(actual, expected)
            save_critic(path, params[:-2], np.zeros(5), np.ones(5), 2.)
            with self.assertRaises(ValueError):
                load_critic(path)

    @unittest.skipUnless(importlib.util.find_spec("torch_directml"), "Optional DirectML environment")
    def test_warm_critic_preserves_scaling_and_rejects_reused_batches(self):
        from critic_checkpoint import save_critic
        from online_value import WarmCritic
        from value import MODEL, gpu
        from value_data import Samples
        from refit import predict
        rng = np.random.default_rng(42)
        x = rng.normal(size=(12, 5)).astype(np.float32)
        batch = Samples(x.copy(), np.ones(12, np.float32), np.ones(12, np.float32), None, None)
        device, _ = gpu.open_device()
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp) / "critic.npz"
            save_critic(path, initialize(5, MODEL, rng), x[0], x[1] ** 2, 2.)
            model = WarmCritic(path, 13)
            initial = model.score(13, x)
            np.testing.assert_array_equal(initial, predict(path, x))
            for bad in ([], [12], [14], [13, 15]):
                with self.assertRaises(ValueError):
                    model.advance(bad, batch, device)
            model.advance([13], batch, device)
            self.assertEqual(model.optimizer.step, 1)
            with self.assertRaises(ValueError):
                model.score(13, x)
            with self.assertRaises(ValueError):
                model.advance([13], batch, device)
            updated = model.score(14, x)
            self.assertFalse(np.array_equal(initial, updated))
            model.advance([14], batch, device)
            self.assertEqual(model.optimizer.step, 2)
            model.export(path)
            np.testing.assert_array_equal(model.score(15, x), predict(path, x))
            np.testing.assert_array_equal(batch.x, x)
            with np.load(path) as saved:
                np.testing.assert_array_equal(saved["mean"], x[0])
                np.testing.assert_array_equal(saved["inverse"], x[1] ** 2)
                self.assertEqual(saved["clip"], 2.)

    def test_holdout_never_becomes_training_data(self):
        with self.assertRaises(ValueError):
            combine([({"holdout": True}, {"test": None}, {})])

    def test_repeat_rejects_evaluation_pair_seed_and_policy_changes(self):
        original = dict(policy='p', temperature=.5, catalog='c', excluded=[1],
                        roster=[dict(id='a', heroId='h'), dict(id='b', heroId='b'), dict(id='c', heroId='c')],
                        fixtures=[dict(a=0, b=1, seed=2, split="train"), dict(a=1, b=2, seed=3, split="test")])
        row = dict(a=0, b=1, seed=4, split="train")
        repeat = dict(original, trainingRepeat=1, fixtures=[row])
        used = {1, 2, 3}
        validate_repeat(original, repeat, 1, used)
        self.assertEqual(used, {1, 2, 3, 4})
        for change in (dict(policy='new'), dict(temperature=1), dict(trainingRepeat=2),
                       dict(fixtures=[dict(row, seed=3)]), dict(fixtures=[dict(row, b=2, a=1)]),
                       dict(fixtures=[dict(row, split="test")]), dict(fixtures=[])):
            with self.subTest(change=change), self.assertRaises(ValueError):
                validate_repeat(original, {**repeat, **change}, 1, {1, 2, 3})
        variant = dict(repeat, paired=True, fixtures=[dict(row, a=3, parents=[0, 1])],
                       roster=original["roster"] + [dict(heroId="h", strategyId="a")])
        validate_repeat(original, variant, 1, {1, 2, 3})
        with self.assertRaises(ValueError):
            validate_repeat(original, variant, 1, used)

    def test_mismatched_metadata_is_rejected(self):
        fixture = dict(a=1, b=0, seed=7)
        roster = [dict(id="a"), dict(id="b")]
        trial = dict(phase="ppo-value", variant="sample", directOpponent=True, directPolicy=True)
        match = dict(matchId=1, startingPlayer=0, seed=7, deckIds=["b", "a"], trial=trial, result=dict(winner=0))
        validate_match(match, 0, fixture, roster)
        for change in (dict(deckIds=["a", "b"]), dict(startingPlayer=1), dict(seed=8),
                       dict(trial=dict(trial, phase="ppo-calibration")), dict(trial=dict(trial, variant="greedy")),
                       dict(trial=dict(trial, directOpponent=False))):
            with self.subTest(change=change), self.assertRaises(ValueError):
                validate_match({**match, **change}, 0, fixture, roster)

    def test_terminal_credit_by_seat(self):
        rows = [dict(owner=0, terminal=False, reward=0), dict(owner=1, terminal=True, reward=-1),
                dict(owner=0, terminal=True, reward=1)]
        returns, weights = targets(rows, 0)
        np.testing.assert_array_equal(returns, [1, -1, 1])
        np.testing.assert_array_equal(weights, [.25, .5, .25])
        rows[1]["reward"] = 1
        with self.assertRaises(ValueError):
            targets(rows, 0)

    def test_single_seat_draw(self):
        returns, weights = targets([dict(owner=1, terminal=True, reward=0)], None)
        np.testing.assert_array_equal(returns, [0])
        np.testing.assert_array_equal(weights, [1])

    @unittest.skipUnless(importlib.util.find_spec("torch_directml"), "Optional DirectML environment")
    def test_critic_gradient(self):
        from value import MODEL, gradients, gpu
        rng = np.random.default_rng(123)
        x = rng.normal(size=(7, 8)).astype(np.float32)
        outcomes = np.array([0, 1, -1, -1, 1, 0, 1], np.float32)
        weights = rng.random(len(outcomes)).astype(np.float32)
        params = initialize(x.shape[1], MODEL, rng)
        activations, scores = forward(params, x)
        delta = (sigmoid(scores) - (outcomes + 1) / 2) * weights / len(weights)
        expected = backward(params, activations, delta[:, None], decay=0)
        actual = gradients(params, x, outcomes, weights, gpu.open_device()[0])
        for a, b in zip(actual, expected, strict=True):
            np.testing.assert_allclose(a, b, atol=1e-6)
