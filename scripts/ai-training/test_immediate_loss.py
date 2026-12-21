import importlib.util
import unittest

import numpy as np

import directml_policy
import entity_encoder
import immediate_loss


class ImmediateLossTest(unittest.TestCase):
    def test_conflicts_and_unobserved_actions(self):
        labels = {}
        entry = {"labels": [[4, 0, 3, 9]], "immediateLosses": {"9": {"defeated": [0], "alternatives": [2, 3]}}}
        immediate_loss.collect_labels(entry, 7, labels)
        targets = np.eye(2, 4, dtype=np.float32)
        self.assertIsNone(immediate_loss.pack(labels, [6, 8], targets, -10))
        known, safe, weights = immediate_loss.pack(labels, [7, 8], targets, -10)
        np.testing.assert_array_equal(known[0], [0, -10, 0, 0])
        np.testing.assert_array_equal(safe[0], [-10, -10, 0, 0])
        np.testing.assert_array_equal(weights, [1, 0])
        np.testing.assert_array_equal(targets.sum(axis=1), [0, 1])
        for invalid in ([], [0], [4], [-1], [2, 2]):
            entry["immediateLosses"]["9"]["alternatives"] = invalid
            with self.assertRaises(ValueError):
                immediate_loss.collect_labels(entry, 7, {})

    @unittest.skipUnless(importlib.util.find_spec("torch"), "Optional PyTorch environment")
    def test_stable_gradient_and_device_parity(self):
        import torch
        devices = ["cpu"]
        if importlib.util.find_spec("torch_directml"):
            devices.append(directml_policy.open_device()[0])
        masks = immediate_loss.pack({0: ([0], [1, 2], False)}, [0, 1], np.eye(2, 4, dtype=np.float32), -1e4)
        for device in devices:
            logits = torch.tensor([[4., 4., 4., 90.], [100., -10., 0., 0.]], device=device, requires_grad=True)
            term = immediate_loss.penalty(logits, [torch.from_numpy(x).to(device) for x in masks])
            term.backward()
            self.assertAlmostEqual(term.item(), np.log(1.5), places=5)
            np.testing.assert_allclose(logits.grad.cpu().numpy(),
                                       [[1 / 3, -1 / 6, -1 / 6, 0], [0, 0, 0, 0]], atol=1e-6)

    def test_signed_distance_uses_lane_order_instead_of_storage_order(self):
        types = ["existing"] + [f"relative.{i}" for i in range(44)]
        lanes = list(range(6, 0, -1)) + list(range(13, 7, -1))
        row = {"lanes": lanes, "edges": [[0, 1, 0]]}
        edges = entity_encoder.read_edges(row, 14, types)
        self.assertEqual(len(edges), 145)
        self.assertEqual(len(set(edges[:, 2])), 45)
        np.testing.assert_array_equal(edges[1], [6, 6, 6])
        np.testing.assert_array_equal(edges[7], [6, 13, 17])
        with self.assertRaises(ValueError):
            entity_encoder.read_edges(row, 10, types)
        with self.assertRaises(ValueError):
            entity_encoder.read_edges({"edges": []}, 14, types)


if __name__ == "__main__":
    unittest.main()
