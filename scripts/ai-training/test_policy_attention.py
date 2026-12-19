import contextlib
import io
import json
import tempfile
import unittest
from pathlib import Path

import numpy as np

from entity_encoder import ATTENTION, WIDTH
from policy_attention import ActionAttention, BUCKET_SIZE, METHODS
from pooling import MEAN
from train_policy import POLICY_VERSION, train_policy


class ActionAttentionTest(unittest.TestCase):
    def setUp(self):
        self.rng = np.random.default_rng(731)
        self.actions = self.rng.normal(size=(8, 8))
        self.counts = np.array([3, 5])
        self.memory = self.rng.normal(size=(9, 8))
        self.lengths = np.array([7, 2])
        self.params = [self.rng.normal(scale=.2, size=shape) for shape in [(8, 8), (8, 16), (8, 8)]]

    def test_gradients(self):
        upstream = self.rng.normal(size=self.actions.shape)
        for memory in (None, (self.memory, self.lengths)):
            block = ActionAttention(self.params, memory)
            _, backward = block.forward(self.actions, self.counts)
            dx = backward(upstream)
            pairs = list(zip([self.actions, *self.params], [dx, *block.grads], strict=True))
            if memory:
                pairs.append((self.memory, block.memory_grad))

            def loss():
                return (block.forward(self.actions, self.counts)[0] * upstream).sum()

            for matrix, gradient in pairs:
                direction = self.rng.normal(size=matrix.shape)
                direction /= np.linalg.norm(direction)
                step = 1e-6
                matrix += step * direction
                plus = loss()
                matrix -= 2 * step * direction
                minus = loss()
                matrix += step * direction
                self.assertAlmostEqual((plus - minus) / (2 * step), (gradient * direction).sum(), places=6)

    def test_permutation_and_identity(self):
        order = [2, 0, 1, 7, 3, 4, 6, 5]
        for memory in (None, (self.memory, self.lengths)):
            block = ActionAttention(self.params, memory)
            y, _ = block.forward(self.actions, self.counts)
            z, _ = block.forward(self.actions[order], self.counts)
            np.testing.assert_allclose(y[order], z, atol=1e-12)
            identity = ActionAttention([*self.params[:2], np.zeros((8, 8))], memory)
            np.testing.assert_array_equal(identity.forward(self.actions, self.counts)[0], self.actions)

    def test_ragged_decisions_are_isolated(self):
        sizes = self.rng.integers(1, 16, BUCKET_SIZE + 3)
        sizes[2] = 174
        actions = self.rng.normal(size=(sizes.sum(), 8))
        lengths = self.rng.integers(1, 12, len(sizes))
        objects = self.rng.normal(size=(lengths.sum(), 8))
        for cross in [False, True]:
            block = ActionAttention(self.params, (objects, lengths) if cross else None)
            y, backward = block.forward(actions, sizes)
            dy = np.zeros_like(y)
            start = sizes[:2].sum()
            end = start + sizes[2]
            dy[start:end] = 1
            dx = backward(dy)
            self.assertFalse(np.any(dx[:start]) or np.any(dx[end:]))
            memory = None
            if cross:
                lo = lengths[:2].sum()
                hi = lo + lengths[2]
                self.assertFalse(np.any(block.memory_grad[:lo]) or np.any(block.memory_grad[hi:]))
                memory = objects[lo:hi], lengths[2:3]
            single = ActionAttention(self.params, memory)
            z, back = single.forward(actions[start:end], sizes[2:3])
            np.testing.assert_allclose(y[start:end], z, atol=1e-12)
            np.testing.assert_allclose(dx[start:end], back(dy[start:end]), atol=1e-12)
            for a, b in zip(block.grads, single.grads, strict=True):
                np.testing.assert_allclose(a, b, atol=1e-10)

    def test_training_and_export(self):
        with tempfile.TemporaryDirectory() as tmp, contextlib.redirect_stdout(io.StringIO()):
            root = Path(tmp)
            objects = root / "entities"
            objects.mkdir()
            meta = {"dataset": tmp, "columns": ["health", "attack"]}
            (objects / "manifest.json").write_text(json.dumps(meta))
            manifest = {"version": POLICY_VERSION, "columns": ["cost"], "splits": {}}
            for i, split in enumerate(("train", "validation", "test")):
                manifest["splits"][split] = dict(games=1, decisions=1, candidates=3, missing=0)
                row = dict(seed=i, hash=str(i), labels=[[3, 2, 1, 1, 0, [0, 1, 2]]])
                (root / (split + ".jsonl")).write_text(json.dumps(row))
                np.array([-1, 2, 0], np.int8).tofile(root / (split + ".bin"))
                data = dict(tokens=[[3, 1], [0, 2]], zones=[[0], [1], []], refs=[[0, -1], [1, -1], [-1, -1]])
                (objects / (split + ".jsonl")).write_text(json.dumps(data))

            (root / "manifest.json").write_text(json.dumps(manifest))
            for method in METHODS:
                with self.assertRaises(ValueError):
                    train_policy(root, root, method=MEAN, action_attention=method)
                out = train_policy(root, root, method=MEAN, entity_method=ATTENTION, entity_folder=objects,
                                   action_attention=method, epochs=3, width=64, checkpoints=[3])
                saved = json.loads((out / "epoch-3.json").read_text())["context"]["entities"]["actions"]
                self.assertEqual(saved["method"], method)
                self.assertEqual([len(p) for p in saved["matrices"]], [WIDTH**2, 2 * WIDTH**2, WIDTH**2])
                self.assertTrue(np.any(saved["matrices"][-1]))

            meta["edgeTypes"] = ["aura", "aura.reverse"]
            (objects / "manifest.json").write_text(json.dumps(meta))
            data["edges"] = [[0, 1, 0], [1, 0, 1]]
            for split in manifest["splits"]:
                (objects / (split + ".jsonl")).write_text(json.dumps(data))
            out = train_policy(root, root, method=MEAN, entity_method=ATTENTION, entity_folder=objects,
                               entity_width=64, epochs=3, width=64, checkpoints=[3])
            saved = json.loads((out / "epoch-3.json").read_text())["context"]["entities"]
            self.assertEqual((saved["width"], saved["heads"]), (64, 4))
            self.assertEqual(len(saved["matrices"]), 6)
            self.assertEqual(saved["relations"]["types"], meta["edgeTypes"])
            self.assertEqual(len(saved["relations"]["weights"]), 8)
            self.assertTrue(np.any(saved["relations"]["weights"]))
