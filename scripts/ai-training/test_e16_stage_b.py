"""Small CPU contracts for E13 replay, weighting and stage B evaluation."""
import importlib.util
from pathlib import Path
import sys
import unittest

E16 = Path(__file__).parent / "reinforcement" / "e16"


@unittest.skipUnless(sys.platform.startswith("linux") and importlib.util.find_spec("torch"), "Linux CPU PyTorch")
class StageBTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        sys.path.insert(0, str(E16))
        cls.addClassCleanup(sys.path.remove, str(E16))

    def test_followups_only_and_no_validation_leak(self):
        from b_sources import votes
        left = dict(result=dict(winner=0))
        right = dict(result=dict(winner=1))
        win = dict(paths=[left,right], points=1)
        tie = dict(paths=[left,left], points=0)
        loss = dict(paths=[right,left], points=-1)
        self.assertEqual(votes(-1, [win,win], 1, "train"), 1)
        self.assertEqual(votes(1, [loss,tie], 1, "train"), -.5)
        self.assertEqual(votes(-1, [win,loss], 1, "train"), 0)
        self.assertEqual(votes(1, [], 1, "validation"), 1)
        for initial, trials, split in [(1,[win],"train"), (0,[win,win],"train"), (1,[win,win],"validation")]:
            with self.assertRaises(ValueError):
                votes(initial,trials,1,split)
        with self.assertRaises(ValueError):
            votes(1,[win,win],0,"train")

    def test_decision_and_fixture_weight(self):
        from b_train import weights
        a = dict(original=1,alternative=2,vote=-1)
        b = dict(original=0,alternative=1,vote=.5)
        zero = dict(original=0,alternative=2,vote=0)
        mass, pairs = weights([dict(seed=1,records=[a,b]),dict(seed=1,records=[zero]),dict(seed=2,records=[b])])
        self.assertEqual(mass.tolist(), [.5,.5,1.])
        self.assertEqual(pairs, [(0,1,2,.25),(0,1,0,.125),(2,1,0,.5)])

    def test_sparse_fields_must_be_named(self):
        from b_cache import trained_columns
        x = dict(state=[[0,[0,2,1,3]],[1,[1,4]]],untrainedColumns=["new"])
        self.assertEqual(trained_columns(x,1), ["new"])
        self.assertEqual(x["state"], [[0,[0,2]]])
        with self.assertRaises(ValueError):
            trained_columns(dict(state=[[0,[1,3]]]),1)

    def test_padding_and_gradient_on_unlabeled_decision(self):
        from b_train import objective, torch
        a = torch.tensor([[0.,0.,-torch.inf],[1.,-1.,0.]])
        b = torch.tensor([[0.,0.,-torch.inf],[1.,-1.,1.]],requires_grad=True)
        rank, kl = objective(a,b,(torch.tensor([[1],[0]]),torch.tensor([[0],[0]]),
                                 torch.tensor([[1.],[0.]]),torch.ones(2)))
        (rank + kl).sum().backward()
        self.assertEqual(kl[0].item(), 0)
        self.assertEqual(rank[1].item(), 0)
        self.assertGreater(kl[1].item(), 0)
        self.assertLess(b.grad[0,1].item(), 0)
        self.assertEqual(b.grad[0,2].item(), 0)
        self.assertGreater(b.grad[1,2].item(), 0)
        self.assertTrue(torch.isfinite(b.grad).all())

    def test_improved_order_can_leave_third_action_first(self):
        from b_evaluate import pair_metrics
        result = pair_metrics([dict(a=False,b=True,first=2,last=2,win=1,lose=0),
                               dict(a=True,b=False,first=1,last=0,win=1,lose=0)])
        self.assertEqual((result["corrected"], result["regressed"]), (1,1))
        self.assertEqual((result["gained"], result["lost"]), (0,1))
