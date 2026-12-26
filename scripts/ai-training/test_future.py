"""Contracts for observed, single-action future labels and independent E13 pairs."""
from copy import deepcopy
import gzip
import hashlib
import importlib.util
import json
from pathlib import Path
import sys
import tempfile
import unittest

import numpy as np

sys.path.insert(0, str(Path(__file__).parent / "reinforcement"))

SCHEMA = dict(replies=["attack", "end-turn"], events=["attackHero"], resources=["health"], units=["onBoard"])


def decision():
    return dict(turn=1, owner=0, selected=1, scores=[0., 1., 2.], pairs=[], sampled=False,
                entities=dict(refs=[[], [], []], tokens=[[0], [0]]),
                target=dict(terminal=None, first=0, events=[1], resources=[-3], units=[[1, 1]]))


class FutureData(unittest.TestCase):
    def test_turn_mass_and_terminal_masks(self):
        from future.dataset import labels, prepare_game
        rows = [decision() for _ in range(3)]
        rows[2].update(owner=1, turn=2, target=dict(terminal=0))
        prepare_game(dict(decisions=rows, starter=0))
        _, chosen, end, first, _, state, units, alive, mass, _ = labels(rows, SCHEMA, 4, 2)
        np.testing.assert_allclose(mass, [.5, .5, 1.])
        np.testing.assert_array_equal(chosen[:, 1], 1.)
        np.testing.assert_array_equal(end.argmax(1), [0, 0, 2])
        np.testing.assert_array_equal(first.sum(1), [1, 1, 0])
        np.testing.assert_allclose(state[:, 0], [-np.log(4), -np.log(4), 0])
        np.testing.assert_array_equal(alive.sum(1), [1, 1, 0])
        self.assertFalse(units[-1].any())
        rows[2]["target"]["first"] = 1
        with self.assertRaises(ValueError):
            labels(rows, SCHEMA, 4, 2)

    def test_split_and_source_integrity(self):
        from future.dataset import Dataset, FORMAT
        with tempfile.TemporaryDirectory() as work:
            root = Path(work)
            policy = b"{}"
            (root / "policy.json").write_bytes(policy)
            games = [dict(seed=k, split=split, starter=i, decisions=[dict(decision(), owner=i)])
                     for k, split in [(12, "train"), (18, "validation")] for i in range(2)]
            data = gzip.compress("\n".join(map(json.dumps, games)).encode())
            (root / "games.gz").write_bytes(data)
            block = dict(name="games.gz", digest=hashlib.sha256(data).hexdigest(),
                         seeds=[12, 18], splits=["train", "validation"])
            manifest = dict(format=FORMAT, targets=SCHEMA, sources=[dict(games=4)], blocks=[block],
                            policy=hashlib.sha256(policy).hexdigest(), temperature=.5)
            path = root / "manifest.json"
            path.write_text(json.dumps(manifest))
            ds = Dataset(root)
            self.assertEqual(len(next(ds.batches("train", 8))), 2)
            self.assertEqual(len(next(ds.batches("validation", 8))), 2)
            block["seeds"][1] = 12
            path.write_text(json.dumps(manifest))
            with self.assertRaises(ValueError):
                Dataset(root)
            (root / "games.gz").write_bytes(data[:-1])
            with self.assertRaises(ValueError):
                next(ds.batches("train", 8))


@unittest.skipIf(importlib.util.find_spec("torch") is None, "requires PyTorch")
class FutureGradients(unittest.TestCase):
    def setUp(self):
        import torch
        from future.loss import initialize
        from types import SimpleNamespace
        torch.manual_seed(52)
        actor = SimpleNamespace(policy=[torch.zeros(2, 4), None, torch.zeros(4, 4)],
                                encoder=[torch.zeros(2, 4)], shared=1)
        self.params = [torch.from_numpy(x).requires_grad_() for x in initialize(actor, SCHEMA, np.random.default_rng(28))]
        self.logits = torch.tensor([[0., 1., 2., 5.]], requires_grad=True)
        self.z = torch.randn(1, 4, 4, requires_grad=True)
        self.outputs = (self.logits, self.z, torch.randn(1, 2, 4), torch.randn(1, 4), torch.randn(1, 4))
        self.row = dict(decision(), mass=1.)

    def loss(self, row, **kwargs):
        import torch
        from parity import gpu
        from future.dataset import labels
        from future.loss import Weights, objective
        batch = gpu.upload(labels([row], SCHEMA, 4, 2), "cpu")
        mask = torch.tensor([[0., 0., 0., gpu.MASK]])
        return objective(self.outputs, mask, batch, self.params, .5, Weights(**kwargs), 1., 1.)[0]

    def test_selected_action_receives_the_only_direct_forecast_gradient(self):
        self.loss(self.row).backward()
        self.assertGreater(float(self.z.grad[0, 1].abs().sum()), 0.)
        self.assertFalse(self.z.grad[0, [0, 2, 3]].any())
        self.assertTrue(all(p.grad is not None and p.grad.isfinite().all() for p in self.params))

    def test_comparison_can_exclude_factual_move_and_ignore_padding(self):
        row = deepcopy(self.row)
        row["pairs"] = [[0, 2, .5]]
        self.loss(row, reply=0., state=0., kl=0.).backward()
        self.assertLess(float(self.logits.grad[0, 2]), 0.)
        self.assertGreater(float(self.logits.grad[0, 0]), 0.)
        self.assertFalse(self.logits.grad[0, [1, 3]].any())

    def test_ending_has_no_opponent_or_resource_gradient(self):
        row = dict(self.row, target=dict(terminal=-1))
        self.loss(row).backward()
        self.assertTrue(self.params[1].grad[:4].any())
        self.assertFalse(self.params[1].grad[4:].any())
        self.assertFalse(self.params[-1].grad.any())
