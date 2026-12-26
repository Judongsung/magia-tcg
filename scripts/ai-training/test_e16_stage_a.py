"""Synthetic tests for the E16 small control and stage A selection rule."""
import importlib.util
import json
from pathlib import Path
import sys
import tempfile
import unittest

E16 = Path(__file__).parent / "reinforcement" / "e16"


@unittest.skipUnless(sys.platform.startswith("linux") and importlib.util.find_spec("torch"), "Linux CPU PyTorch")
class StageATest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        sys.path.insert(0, str(E16))
        cls.addClassCleanup(sys.path.remove, str(E16))

    def test_control_uses_mean_context_and_export_preserves_frozen_encoder(self):
        from stage_a import Control, export, torch
        from stage_summary import check_control
        hidden = dict(weights=[0.] * 2048, bias=[0.] * 32)
        last = dict(weights=[1.] + [0.] * 31, bias=[-3.])
        context = dict(weights=[0.] * 2048, entities=dict(width=64))
        hidden["weights"][1] = 2.
        context["weights"][0] = -1.
        source = dict(layers=[dict(frozen=True), hidden, last], context=context)
        model = Control(source)
        self.assertEqual(sum(p.numel() for p in model.parameters()), 4161)
        rows = torch.ones(3, 64)
        means = torch.ones(2, 64)
        means[1] *= 4
        scores = model(None, rows, means, None, torch.tensor([0, 0, 1]))
        self.assertEqual(scores.tolist(), [-2., -2., -3.])
        with tempfile.TemporaryDirectory() as folder:
            base, output = Path(folder) / "base.json", Path(folder) / "epoch.json"
            base.write_text(json.dumps(source))
            export(model, base, "", output)
            check_control(base, output, True)
            with torch.no_grad():
                model.out.bias.add_(1.)
            export(model, base, "", output)
            check_control(base, output)
            with self.assertRaisesRegex(ValueError, "initialization"):
                check_control(base, output, True)
            source["context"]["entities"]["width"] += 1
            base.write_text(json.dumps(source))
            with self.assertRaisesRegex(ValueError, "frozen"):
                check_control(base, output)

    def test_order_is_repeatable_and_epoch_specific(self):
        from stage_a import permutation, torch
        first = permutation(80, 0)
        self.assertTrue(torch.equal(first.sort().values, torch.arange(80)))
        self.assertTrue(torch.equal(first, permutation(80, 0)))
        self.assertFalse(torch.equal(first, permutation(80, 1)))

    def test_lost_wins_disqualify_even_with_lower_loss(self):
        from stage_summary import select
        stats = {"regions1": dict(missed=["win"], loss=.5), "regions2": dict(missed=[], loss=.7),
                 "regions3": dict(missed=[], loss=.6), "control1": dict(missed=[], loss=.4)}
        self.assertEqual(select(stats, "regions"), "regions3")
        stats["regions2"]["missed"] = ["one"]
        stats["regions3"]["missed"] = ["two"]
        self.assertIsNone(select(stats, "regions"))
