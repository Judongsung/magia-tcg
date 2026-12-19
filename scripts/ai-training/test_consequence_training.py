import importlib.util
import json
from pathlib import Path
import tempfile
from types import SimpleNamespace
import unittest

import numpy as np

import consequence_training as ct


class ConsequenceTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        root = self.root = Path(folder.name)
        self.data = root / "source"
        self.data.mkdir()
        schema = dict(dataset=str(self.data), entityFolder=str(root), resourceColumns=["mana"], objectColumns=["hp"])
        (root / "manifest.json").write_text(json.dumps(schema))
        source = dict(hash="a", labels=[[3, 0, 1, 4], [2, 1, 1, 5]])
        (self.data / "train.jsonl").write_text(json.dumps(source))
        results = [dict(resources=[-2], changes=[[1, -1]]), dict(resources=[0], changes=[])]
        self.labels = dict(hash="a", steps={"4": dict(indices=[2, 0], results=results)})
        self.transitions = SimpleNamespace(counts=np.array([2, 0]), offsets=np.array([[2, 0], [0, 0]]))

    def load(self, mode):
        (self.root / "train.jsonl").write_text(json.dumps(self.labels))
        return ct.Forecast(self.root, self.data, self.root, mode, self.transitions, [([0, 1],), ([0],)], 4, 3, 10)

    def test_includes_unchanged_alternative_and_excludes_unlabelled_step(self):
        data = self.load(ct.BOTH)
        self.assertIsNone(data.objects[1])
        tokens, values = data.objects[0]
        np.testing.assert_array_equal(tokens, [1])
        np.testing.assert_allclose(values[:, 0, 0], [-np.log(2), 0])
        self.assertEqual(data.info["labels"], 2)

    def test_rejects_shuffled_or_out_of_bounds_labels(self):
        self.labels["steps"]["4"]["indices"] = [0, 2]
        with self.assertRaises(ValueError):
            self.load(ct.BOTH)
        with self.assertRaises(ValueError):
            ct.object_table([dict(changes=[[2, 1]])], 2, 1)
        with self.assertRaises(ValueError):
            ct.object_table([dict(changes=[[1, 1], [1, -1]])], 2, 1)

    def test_state_target_tracks_effect_only_changes_and_unchanged_alternatives(self):
        path = self.root / "manifest.json"
        schema = json.loads(path.read_text())
        schema["observation"] = dict(version=1, columns=["unused", "unit/tags=shield"])
        path.write_text(json.dumps(schema))
        a, b = self.labels["steps"]["4"]["results"]
        a["state"], b["state"] = [[0, [1, -1]]], []
        data = self.load(ct.BOTH)
        np.testing.assert_array_equal(data.objects[0][0], [1, 0])
        fields, values, weights = data.pack_states(np.array([0, 1]), np.ones((2, 2)), 2)
        np.testing.assert_array_equal(fields, [1])
        np.testing.assert_allclose(values[0, :, 1, 0], [-np.log(2), 0])
        self.assertEqual(np.count_nonzero(weights), 2)
        b["state"] = [[0, [0, 1, 0, 2]]]
        with self.assertRaises(ValueError):
            self.load(ct.BOTH)

    @unittest.skipUnless(importlib.util.find_spec("torch"), "Optional PyTorch backend")
    def test_joint_loss_is_average_and_gradients_only_reach_selected_rows(self):
        import torch
        # PyTorch fixes its device queues at the first backward pass, even on CPU.
        if importlib.util.find_spec("torch_directml"):
            import torch_directml  # noqa: F401
        rng = np.random.default_rng(301)
        z = torch.tensor(rng.normal(size=(2, 3, 4)), dtype=torch.float32, requires_grad=True)
        h = torch.tensor(rng.normal(size=(2, 2, 3)), dtype=torch.float32, requires_grad=True)
        ids = np.array([1, 0])
        refs = np.zeros((2, 9, 2), np.float32)
        refs[1, 6, 1] = 1

        def loss(mode):
            data = self.load(mode)
            params = [torch.from_numpy(p + .2) for p in data.params]
            return data.loss(z, h, refs, params, ids, np.ones(2, np.float32), torch.from_numpy)

        joint = loss(ct.BOTH)
        torch.testing.assert_close(joint, (loss(ct.RESOURCE) + loss(ct.OBJECT)) / 2)
        joint.backward()
        self.assertGreater(z.grad[1, 2].abs().sum(), 0)
        self.assertGreater(h.grad[1, 1].abs().sum(), 0)
        self.assertEqual(z.grad[0].abs().sum() + z.grad[1, 1].abs().sum(), 0)
        self.assertEqual(h.grad[0].abs().sum() + h.grad[1, 0].abs().sum(), 0)
