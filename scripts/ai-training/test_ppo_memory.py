import importlib.util
import json
import sys
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace

sys.path.insert(0, str(Path(__file__).parent / "reinforcement"))


@unittest.skipUnless(importlib.util.find_spec("torch_directml"), "Optional DirectML environment")
class MemoryTest(unittest.TestCase):
    def setUp(self):
        import torch
        from rollout_memory import RolloutMemory
        self.plan = dict(compact=True)
        self.memory = RolloutMemory(SimpleNamespace(device="cpu"), "test", self.plan, {})
        self.rows = [dict(matchId=2, step=1, owner=0, entities={"refs": [[], [], []]}),
                     dict(matchId=1, step=1, owner=1, entities={"refs": [[], []]})]
        self.tensors = (None, None, torch.ones(2, 2), torch.arange(12.).reshape(2, 3, 2), torch.zeros(2, 3, 3))
        self.memory.remember(self.rows, self.tensors)

    def test_out_of_order_and_padding(self):
        import torch
        from unittest.mock import patch
        self.tensors[3].zero_()
        self.memory.actor.policy = []
        with patch("rollout_memory.gpu.action_scores", return_value=(None, None, None)) as score:
            _, _, _, x, _ = self.memory.encode(1, [dict(step=1, owner=1, scores=[0, 0])])
            self.assertTrue(torch.equal(x, torch.tensor([[[6., 7.], [8., 9.]]])))
            self.assertEqual(score.call_args.args[2].tolist(), [[[.5], [.5]]])
        self.assertEqual(list(self.memory.pending), [(2, 1, 0)])
        with self.assertRaises(ValueError):
            self.memory.encode(1, [dict(step=1, owner=1, scores=[0, 0])])

    def test_missing_duplicate_or_wrong_width(self):
        with self.assertRaises(ValueError):
            self.memory.remember(self.rows, self.tensors)
        with self.assertRaises(ValueError):
            self.memory.encode(1, [dict(step=1, owner=0, scores=[0, 0])])
        with self.assertRaises(ValueError):
            self.memory.encode(2, [dict(step=1, owner=0, scores=[0, 0])])

    def test_memory_manifest_checks(self):
        from optimizer import checksum
        with self.assertRaises(ValueError):
            self.memory.finish_match(b"{}", {"match": {"matchId": 2}})
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp)
            (folder / "policy.json").write_bytes(b"{}")
            self.plan["policy"] = checksum(folder / "policy.json")
            (folder / "schedule.json").write_text(json.dumps(self.plan))
            game = {"match": {"matchId": 1}}
            self.memory.finish_match(json.dumps(game).encode(), game)
            complete = dict(matches=1, sha256=self.memory.digest.hexdigest())
            (folder / "complete.json").write_text(json.dumps(complete))
            self.assertEqual(self.memory.checked(folder)[1], complete)
            self.memory.digest.update(b"changed")
            with self.assertRaises(ValueError):
                self.memory.checked(folder)
