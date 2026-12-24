import importlib.util
import json
from pathlib import Path
import sys
import tempfile
import unittest

import numpy as np

sys.path.insert(0, str(Path(__file__).parent / "reinforcement"))


@unittest.skipUnless(importlib.util.find_spec("torch"), "Requires PyTorch")
class CachedCriticTest(unittest.TestCase):
    def test_extension_cannot_mix_policies_or_reuse_evaluation_data(self):
        from cached_value import validate_extension, checksum

        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            reserved = root / "reserved.json"
            reserved.write_bytes(b"{}")
            original = dict(policy="hash", catalog="test", temperature=.5, phase="ppo-value",
                            fixtures=[dict(seed=42, split="test")])
            extra = dict(original, exclusions=checksum(reserved), fixtures=[dict(seed=73, split="train")])
            validate_extension(root, original, extra)
            for change in [dict(policy="other"), dict(temperature=1), dict(exclusions="wrong"),
                           dict(fixtures=[dict(seed=42, split="train")]), dict(fixtures=[dict(seed=77, split="test")])]:
                with self.assertRaises(ValueError):
                    validate_extension(root, original, extra | change)

    def test_interleaved_rows_match_both_seats_and_reject_corruption(self):
        from cached_value import cached_games, load_cached, checksum, FEATURES, MATCHES, LAYOUT, COMPLETE

        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "policy.json").write_bytes(b"{}")
            plan = dict(phase="ppo-value", policy=checksum(root / "policy.json"), temperature=.5,
                        roster=[dict(id="one"), dict(id="two")], fixtures=[dict(a=0, b=1, seed=44, split="train")])
            (root / "schedule.json").write_text(json.dumps(plan))
            path = root / "batch-0"
            path.mkdir()
            trial = dict(phase="ppo-value", variant="sample", directPolicy=True, directOpponent=True)
            games = []
            for i in [1, 2]:
                match = dict(matchId=i, trial=trial, seed=44, startingPlayer=i-1, result=dict(winner=1),
                             deckIds=["one", "two"])
                decisions = [dict(step=j+1, owner=j, terminal=True, reward=2*j-1) for j in [0, 1]]
                games.append(dict(match=match, decisions=decisions, states=[{}, {}], unknown=[]))
            (path / MATCHES).write_text("".join(json.dumps(g) + "\n" for g in games))
            layout = dict(shape=[4, 4], checked=4, maxError=0.)
            (path / LAYOUT).write_text(json.dumps(layout))
            rows = np.array([[2, 1, 0, 3], [1, 2, 1, 2], [2, 2, 1, 4], [1, 1, 0, 1]], dtype="<f4")
            digest = checksum(root / "schedule.json")

            def commit():
                rows.tofile(path / FEATURES)
                hashes = {f: checksum(path / f) for f in [FEATURES, MATCHES, LAYOUT]}
                info = dict(offset=0, count=2, stats=dict(boundary=dict(maxError=0.), decisions=4), files=hashes,
                            unknown=[], plan=digest)
                (path / COMPLETE).write_text(json.dumps(info))

            commit()
            samples = list(cached_games(root, plan, digest, 0))
            np.testing.assert_array_equal(np.vstack([x for _, x, _, _ in samples]).ravel(), [1, 2, 3, 4])
            for _, _, outcome, weight in samples:
                np.testing.assert_array_equal(outcome, [-1, 1])
                np.testing.assert_array_equal(weight, [.5, .5])
            (path / FEATURES).write_bytes(b"")
            with self.assertRaisesRegex(ValueError, "Corrupt"):
                list(cached_games(root, plan, digest, 0))
            rows[0] = rows[1]
            commit()
            with self.assertRaisesRegex(ValueError, "Duplicate feature"):
                list(cached_games(root, plan, digest, 0))
            plan["fixtures"] *= 2
            (root / "schedule.json").write_text(json.dumps(plan))
            with self.assertRaisesRegex(ValueError, "Duplicate self-play seed"):
                load_cached(root)

    def test_dropout_is_training_only_and_repeatable(self):
        from value import calibration, critic_logits
        import torch

        layers = [torch.eye(3), torch.zeros(3), torch.ones(3, 1), torch.zeros(1)]
        x = np.ones((32, 3), np.float32)
        first = critic_logits(layers, x, "cpu", .2, np.random.default_rng(7))
        second = critic_logits(layers, x, "cpu", .2, np.random.default_rng(7))
        np.testing.assert_array_equal(first.numpy(), second.numpy())
        self.assertGreater(float(first.std()), 0)
        np.testing.assert_array_equal(critic_logits(layers, x, "cpu").numpy(), np.full(32, 3))
        stats = calibration(np.array([1., -1.]), np.ones(2), np.zeros(2))
        self.assertEqual(stats["ece"], 0)
        self.assertEqual(stats["brier"], .25)
