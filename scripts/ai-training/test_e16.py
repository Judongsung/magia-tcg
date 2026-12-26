"""E16 CPU pilot contracts. Synthetic measurements require no private artifacts."""
import importlib.util
import sys
import tempfile
import unittest
from pathlib import Path

import numpy as np

PILOT = Path(__file__).parent / "reinforcement" / "e16"


@unittest.skipUnless(sys.platform.startswith("linux") and importlib.util.find_spec("torch"), "Linux CPU PyTorch")
class E16Test(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        sys.path.insert(0, str(PILOT))
        cls.addClassCleanup(sys.path.remove, str(PILOT))

    def test_regions_ignore_exhausted_species_and_count_effect_endpoints_once(self):
        from model import Encoder, WIDTH, torch
        encoder = Encoder.__new__(Encoder)
        encoder.deck, encoder.effects = 7, {11}
        tokens = torch.arange(6, dtype=torch.float32)[:, None].expand(6, WIDTH)
        zones = torch.arange(7, dtype=torch.float32)[:, None].expand(7, WIDTH).flatten()
        sample = dict(zones=[[0], [1]], state=[[2, [7, 1]], [3, [7, 2]]],
                      edges=[[4, 5, 11], [5, 4, 11], [0, 1, 13]])
        values = encoder.regions(sample, tokens, zones).reshape(-1, WIDTH)
        self.assertEqual(values[:, 0].tolist(), [0, 1, 2, 3, 3, 4, 5, 6, 4.5, 0, 1])
        sample.update(state=[], edges=[])
        self.assertFalse(encoder.regions(sample, tokens, zones).reshape(-1, WIDTH)[[3, 8]].any())

    def test_cache_incomplete_and_corruption_fail(self):
        from cache import BLOCK, FORMAT, SEED, TRAIN, TOTAL, digest, verify
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            path = root / "block-0.npz"
            path.write_bytes(b"original")
            games = [dict(split="train" if i < TRAIN else "validation", seed=i // 2, starter=i % 2)
                     for i in range(TOTAL)]
            block = dict(split="train", file=path.name, sha256=digest(path), games=BLOCK)
            manifest = dict(format=FORMAT, plan=dict(seed=SEED, games=games), blocks=[block])
            self.assertEqual(verify(root, manifest, False), BLOCK)
            with self.assertRaises(ValueError):
                verify(root, manifest)
            games[TRAIN]["seed"] = games[TRAIN + 1]["seed"] = games[0]["seed"]
            with self.assertRaisesRegex(ValueError, "Duplicate seed"):
                verify(root, manifest, False)
            games[TRAIN]["seed"] = games[TRAIN + 1]["seed"] = TRAIN // 2
            path.write_bytes(b"modified")
            with self.assertRaises(ValueError):
                verify(root, manifest, False)

    def test_zero_residual_update_exact_restart_and_policy_binding(self):
        from fit import Dataset, Residual, SEED, checkpoint, restore, train_step, torch
        torch.manual_seed(SEED)
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            policy = "baseline"
            labels = [[1, 0, 3, 2, 1], [1, 0, 4, 3, 0], [1, 1, 5, 2, 0]]
            rng = np.random.default_rng(SEED)
            np.savez(root / "data.npz", labels=labels, regions=rng.standard_normal((3, 704), dtype="f"),
                     context=rng.standard_normal((3, 64), dtype="f"), actions=rng.standard_normal((7, 64), dtype="f"),
                     scores=np.arange(7, dtype="f"), orders=np.arange(3))
            games = [dict(split="train", seed=1, starter=i, decisions=n) for i, n in enumerate([2, 1])]
            manifest = dict(plan=dict(games=games), blocks=[dict(file="data.npz", split="train")])
            data = Dataset(root, manifest, "train")
            self.assertEqual(data.weights.tolist(), [.75, .75, 1.5])
            order = torch.tensor([1, 2, 0])
            features, padded = data.batch(order)
            model = Residual()
            self.assertEqual(sum(p.numel() for p in model.parameters()), 1126273)
            self.assertTrue(torch.equal(model(*features), features[3]))
            self.assertTrue(padded(features[3])[1, 2].isneginf())
            optimizer = torch.optim.AdamW(model.parameters())
            train_step(model, optimizer, data, order[:2], 0, 2)
            self.assertFalse(torch.equal(model(*features), features[3]))
            progress = root / "progress.pt"
            checkpoint(progress, policy, model, optimizer, order, 1, 1.)
            train_step(model, optimizer, data, order[2:], 1, 2)
            resumed = Residual()
            opt = torch.optim.AdamW(resumed.parameters())
            with self.assertRaises(ValueError):
                restore(progress, policy, resumed, opt, order.flip(0))
            self.assertEqual(restore(progress, policy, resumed, opt, order), (1, 1.))
            train_step(resumed, opt, data, order[2:], 1, 2)
            for a, b in zip(model.parameters(), resumed.parameters(), strict=True):
                self.assertTrue(torch.equal(a, b))
            path = root / "residual.json"
            resumed.export(path, policy)
            self.assertTrue(torch.equal(model(*features), Residual.load(path, policy)(*features)))
            with self.assertRaises(ValueError):
                Residual.load(path, "other")
