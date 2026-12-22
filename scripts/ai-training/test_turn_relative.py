import importlib.util
import sys
import unittest
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).parent / "reinforcement"))


@unittest.skipUnless(importlib.util.find_spec("torch"), "Requires the policy training environment")
class TurnRelativeTests(unittest.TestCase):
    def test_pair_worlds_before_comparing_alternatives(self):
        from strategies.turn_relative import relative_returns
        results = [[0, 0], [1, 0], [0, 1], [1, 1]]
        np.testing.assert_allclose(relative_returns(results, 0), [4 / 3, 0, 0, -4 / 3])
        np.testing.assert_allclose(relative_returns(results, 1), [-4 / 3, 0, 0, 4 / 3])
        np.testing.assert_array_equal(relative_returns([[None, None]], 1), [0])
        np.testing.assert_array_equal(relative_returns([[0, 1], [1, 0]], 0), [0, 0])

    def test_length_normalization_and_equal_world_weight(self):
        from strategies.turn_relative import pooling
        p = pooling([[1, 3], [2, 1]])
        np.testing.assert_allclose(p.sum(axis=1), [1, 1])
        np.testing.assert_allclose(p @ [1, 0, 0, 0, 0, 0, -1], [.5, -.5])
        with self.assertRaises(ValueError):
            pooling([[0, 1]])

    def test_relative_gradient_has_no_length_or_tie_bias(self):
        import torch
        from strategies.turn_relative import objective, pooling
        delta = torch.zeros(8, requires_grad=True)
        loss, ratio, _ = objective(delta, torch.zeros_like(delta), torch.from_numpy(pooling([[1, 3], [1, 1], [1, 1]])),
                                   torch.tensor([1., -1., 0.]))
        loss.backward()
        np.testing.assert_allclose(ratio.detach().numpy(), [1, 1, 1])
        np.testing.assert_allclose(delta.grad[:4].sum().item(), -delta.grad[4:6].sum().item(), atol=1e-7)
        self.assertLess(delta.grad[0].item(), 0)
        np.testing.assert_array_equal(delta.grad[6:].numpy(), [0, 0])
