import importlib.util
import json
import sys
import tempfile
import unittest
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).parent / "reinforcement"))
from strategies.gae import advantages


class PolicyTest(unittest.TestCase):
    @unittest.skipUnless(importlib.util.find_spec("torch_directml"), "Optional DirectML environment")
    def test_critic_refit_keeps_matchups_and_seeds_separate(self):
        from refit import check_split
        train = dict(a=0, b=1, split="train", seed=99)
        test = dict(a=2, b=1, split="test", seed=100)
        seeds, pairs = set(), {}
        check_split([train, dict(train, seed=98)], False, seeds, pairs)
        check_split([test], True, seeds, pairs)
        for row, evaluation in [(train, False), (dict(test, seed=101, a=1, b=0), True),
                                (dict(test, seed=101, split="validation"), True),
                                (dict(test, seed=101), False), (dict(train, seed=101), True)]:
            with self.assertRaises(ValueError):
                check_split([row], evaluation, seeds, pairs)

    @unittest.skipUnless(importlib.util.find_spec("torch_directml"), "Optional DirectML environment")
    def test_value_comparison_weights_games_and_preserves_turn_boundaries(self):
        from refit import Samples, compare
        batch = Samples(None, np.array([1, -1, -1]), np.array([1., .5, .5]), None, np.array([10, 11, 21]))
        scores = compare(batch, np.array(["self", "beam", "beam"]), np.zeros(3))
        self.assertEqual(scores["all"]["meanTarget"], .5)
        self.assertEqual(scores["beam"]["meanTarget"], 0)
        self.assertEqual(scores["all"]["explainedVariance"], 0)
        for stage in ("early", "middle", "late"):
            self.assertEqual(scores[stage]["decisions"], 1)
            self.assertEqual(scores[stage]["accuracy"], .5)

    def test_optimizer_resume_preserves_every_update_and_rejects_mixed_checkpoints(self):
        import optimizer
        params = [np.array([[.3, -.1]], np.float32), np.array([.2], np.float32)]
        grads = [np.full_like(x, .05) for x in params]
        adam = optimizer.resume(params, .01, None, {})
        for _ in range(3):
            adam.update(params, grads)
        with tempfile.TemporaryDirectory() as path:
            directory = Path(path)
            report = dict(generation=1, stable=True, sha256="policy", reference="base", critic="value", settings={"learningRate": .01},
                          optimizer=optimizer.save(adam, directory))
            (directory / optimizer.REPORT).write_text(json.dumps(report), encoding="utf-8")
            evidence = dict(generation=2, actor="policy", reference="base", critic="value")
            copy = [x.copy() for x in params]
            resumed = optimizer.resume(copy, .01, directory, evidence)
            updated = dict(evidence, critic="refit")
            refit = dict(passed=True, checkpoint="policy", actor="base", previousCritic="value", critic="refit")
            restored = optimizer.resume(copy, .01, directory, updated, refit=refit)
            self.assertEqual(restored.step, resumed.step)
            for (_, a), (_, b) in zip(optimizer.moments(restored), optimizer.moments(resumed), strict=True):
                np.testing.assert_array_equal(a, b)
            for key in refit:
                with self.subTest(key=key), self.assertRaises(ValueError):
                    optimizer.resume(copy, .01, directory, updated, refit={**refit, key: None})
            with self.assertRaises(ValueError):
                optimizer.resume(copy, .01, None, updated, refit=refit)
            faster_params = [x.copy() for x in params]
            faster = optimizer.resume(faster_params, .04, directory, evidence, allow_rate_change=True)
            self.assertEqual(faster.step, resumed.step)
            for (_, a), (_, b) in zip(optimizer.moments(faster), optimizer.moments(resumed), strict=True):
                np.testing.assert_array_equal(a, b)
            negative = [-x for x in grads]
            before = [x.copy() for x in params]
            faster.update(faster_params, negative)
            adam.update(params, negative)
            resumed.update(copy, negative)
            self.assertEqual(resumed.step, 4)
            for a, b in zip(params, copy, strict=True):
                np.testing.assert_array_equal(a, b)
            for old, slow, fast in zip(before, copy, faster_params, strict=True):
                np.testing.assert_allclose(fast - old, 4 * (slow - old), atol=1e-7)
            for key, value in [("actor", "other"), ("generation", 3), ("critic", "other"), ("reference", "other")]:
                with self.assertRaises(ValueError):
                    optimizer.resume(copy, .01, directory, {**evidence, key: value})
            with self.assertRaises(ValueError):
                optimizer.resume(copy, .02, directory, evidence)
            (directory / optimizer.STATE).write_bytes(b"corrupt")
            with self.assertRaises(ValueError):
                optimizer.resume(copy, .04, directory, evidence, allow_rate_change=True)

    @unittest.skipUnless(importlib.util.find_spec("torch_directml"), "Optional DirectML environment")
    def test_ppo_epochs_and_opponent_diagnostics(self):
        from strategies.gae import diagnostics
        from training.clipped import batches
        ids = np.arange(531)
        orders = list(batches(ids, 3))
        for epoch in range(1, 4):
            order = np.concatenate([group for n, group in orders if n == epoch])
            np.testing.assert_array_equal(np.sort(order), ids)
        self.assertFalse(np.array_equal(orders[0][1], orders[3][1]))
        a = ("self", np.array([1., -1.]), np.array([.5, .5]), np.array([3., -3.]), np.ones(2), np.ones(2))
        b = ("beam", np.array([-1.]), np.ones(1), np.zeros(1), np.zeros(1), np.zeros(1))
        stats = diagnostics([a, b])
        self.assertIsNone(stats["beam"]["explainedVariance"])
        self.assertGreater(stats["self"]["explainedVariance"], .9)
        self.assertEqual(stats["all"]["normalizedEntropy"], .5)
        normalized = np.array([.25, 1., -1.25])
        compared = diagnostics([a, b], normalized)
        self.assertEqual(compared["self"]["meanNormalizedAdvantage"], .625)
        self.assertEqual(compared["self"]["signChangesIfCentered"], 1)
        self.assertEqual(compared["beam"]["meanNormalizedAdvantage"], -1.25)
        np.testing.assert_array_equal(normalized, [.25, 1., -1.25])

    @unittest.skipUnless(importlib.util.find_spec("torch_directml"), "Optional DirectML environment")
    def test_reference_policy_is_independent_of_behavior_probability(self):
        import torch
        from training.clipped import objective, gpu
        device, _ = gpu.open_device()
        current = torch.tensor([[0., 1.]]).to(device)
        reference = -current
        chosen = torch.tensor([[0., 1.]]).to(device)
        old = torch.log_softmax(current / .5, dim=1)[:, 1]
        args = current, current * 0, reference, chosen, old, old * 0, .5
        loss, ratio, kl = objective(*args)
        self.assertAlmostEqual(ratio.cpu().item(), 1.)
        self.assertGreater(kl.cpu().item(), 1.)
        self.assertAlmostEqual(loss.cpu().item(), .02 * kl.cpu().item())
        for weight in (0., .002):
            custom, new_ratio, new_kl = objective(*args, reference_weight=weight)
            self.assertAlmostEqual(custom.cpu().item(), weight * kl.cpu().item())
            self.assertEqual(new_ratio.cpu().item(), ratio.cpu().item())
            self.assertEqual(new_kl.cpu().item(), kl.cpu().item())

    def test_interleaved_seat_advantages(self):
        rows = [dict(owner=0, terminal=False, reward=0), dict(owner=1, terminal=True, reward=-1),
                dict(owner=0, terminal=True, reward=1)]
        values = np.array([.1, -.2, .4])
        np.testing.assert_allclose(advantages(rows, 0, values), [.87, -.8, .6])
        np.testing.assert_allclose(advantages(rows, 0, values, .99), [.894, -.8, .6])
        np.testing.assert_allclose(advantages(rows, 0, values, .5), [.6, -.8, .6])
        np.testing.assert_allclose(advantages(rows, 0, values, 1.), [.9, -.8, .6])
        np.testing.assert_allclose(advantages(rows, 0, values, 0.), [.3, -.8, .6])
        with self.assertRaises(ValueError):
            advantages(rows, 1, values)
        for trace in (-.01, 1.01, np.nan):
            with self.assertRaises(ValueError):
                advantages(rows, 0, values, trace)

    @unittest.skipUnless(importlib.util.find_spec("torch_directml"), "Optional DirectML environment")
    def test_temperature_and_signed_clipping_on_gpu(self):
        import torch
        from training.clipped import objective, CLIP, REFERENCE_WEIGHT, gpu
        device, _ = gpu.open_device()
        tensor = lambda x: torch.tensor(x, dtype=torch.float32).to(device)
        scores = tensor([[.5, 0., 0.], [0., .5, 0.]]).requires_grad_()
        mask = tensor([[0., 0., gpu.MASK]] * 2)
        chosen = tensor([[1., 0., 0.]] * 2)
        adv = tensor([1., -1.])
        old = tensor([-np.log(2)] * 2)
        losses, ratios, kl = objective(scores, mask, scores.detach() * 0, chosen, old, adv, .5)
        losses.sum().backward()
        np.testing.assert_allclose(ratios.detach().cpu().numpy(), 2 / (1 + np.exp([-1., 1.])), atol=1e-5)
        np.testing.assert_allclose((losses - REFERENCE_WEIGHT * kl).detach().cpu().numpy(),
                                   [-1 - CLIP, 1 - CLIP], atol=1e-5)
        np.testing.assert_array_equal(scores.grad.cpu().numpy()[:, 2], 0)
        self.assertTrue(np.isfinite(scores.grad.cpu().numpy()).all())
