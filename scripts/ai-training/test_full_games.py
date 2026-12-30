"""Small deterministic E33 checks that need neither the cloud archive nor game data."""
from collections import Counter
from pathlib import Path
import sys
import tempfile
import unittest

import numpy as np
import torch

sys.path.insert(0, str(Path(__file__).resolve().parent / "reinforcement"))
from fullGames.dataset import HORIZONS, Episodes, TRAIN, VALIDATION, decode, schedule, weights
from fullGames.objective import EpisodeHead, add_gradients, trunk_share, TRUNK_SHARE, WARMUP_STEPS
from fullGames.trainer import FullPass, broaden_support
from fullGames.evaluation import Metrics


def example(i):
    return dict(seed=100+i, matchId=i, owner=i % 2, cell=str(i), selected=1, count=3,
                target=dict(frames=[[1, None, 0], [2, 0, 0], "loss"], final="loss"))


def stats():
    return dict(fields=["a", "b", "c"], scale=[[1., .25, .25]]*3, changed=[[1, 0, 0]]*3,
                counts=[[1, 0, 0, 0], [1, 0, 0, 0], [0, 0, 1, 0], [0, 1, 0, 0]])


class FullGamesTests(unittest.TestCase):
    def setUp(self):
        torch.set_num_threads(1)
        torch.use_deterministic_algorithms(True)
        torch.manual_seed(62033)

    def test_terminal_and_hidden_masks(self):
        row = example(0)
        goals = decode([row], 3)
        self.assertEqual(goals.outcome.tolist(), [[0, 0, 2, 1]])
        self.assertTrue(np.isnan(goals.delta[0, 0, 1]))
        self.assertEqual(goals.delta[0, 0, 2], 0)
        self.assertTrue(np.isnan(goals.delta[0, 2]).all())
        bad = [dict(row, selected=3), dict(row, target=dict(frames=["win"]*3, final="loss")),
               dict(row, target=dict(frames=["draw", [1, 1, 1], "draw"], final="draw")),
               dict(row, target=dict(frames=["loss"]*2, final="loss"))]
        for r in bad:
            with self.assertRaises(ValueError):
                decode([r], 3)

    def test_cell_and_game_balance(self):
        rows = []
        for i in range(96):
            rows += [example(i)] * (i%13+1)
        rows.append(dict(example(10), matchId=999))
        counts = Counter(str(i) for i in range(96))
        counts["10"] += 1
        w = weights(rows, counts, 79)
        sums = Counter()
        for row, value in zip(rows, w, strict=True):
            sums[row["cell"]] += value
        np.testing.assert_allclose(list(sums.values()), 79/96)
        self.assertAlmostEqual(w[-1], 79/192)
        self.assertAlmostEqual(w.sum(), 79)
        separately = [example(1), example(1), dict(example(1), seed=9876)]
        np.testing.assert_allclose(weights(separately, {"1": 2}, 1), [.25, .25, .50])

    def test_every_job_once_even_with_remainder(self):
        lengths = [100 + i % 30 for i in range(480)]
        groups = schedule(lengths, 79)
        self.assertEqual(groups, schedule(lengths, 79))
        self.assertEqual(len(groups), 79)
        self.assertEqual(sorted(k for group in groups for k in group), list(range(480)))
        self.assertNotIn([], groups)
        with self.assertRaises(ValueError):
            schedule([2, 5], 3)

    def test_fit_only_training_statistics_and_expand_seen_rows(self):
        data = Episodes.__new__(Episodes)
        data.split = VALIDATION
        with self.assertRaises(ValueError):
            data.statistics()
        data.split = TRAIN
        data.entries = [None]
        data.fields = ["a", "b", "c"]
        data.cells = {str(k): 1 for k in range(96)}
        data.counts = {"eligible":96}
        data.labels = lambda i: [example(k) for k in range(96)]
        result = data.statistics()
        self.assertEqual(result["observed"], [[96, 0, 96], [96, 96, 96], [0, 0, 0]])
        self.assertEqual(result["changed"][1], [96, 0, 0])
        self.assertAlmostEqual(result["scale"][0][0], np.log(2))
        self.assertEqual(result["counts"][-1], [0, 96, 0, 0])
        schema = dict(definitions=dict(records=[dict(features=[[0, 1]])], options=[], parts=[[[3, 1]]]))
        support = dict(relations={1}, state={1, 40}, tokens={2}, definitions={1})
        params = [dict(name=k, unobservedRows=[1, 2, 3]) for k in ("definition", "state", "object", "second.relations")]
        broaden_support(params, support, schema)
        self.assertEqual([x["unobservedRows"] for x in params], [[1, 2], [2, 3], [1, 3], [2, 3]])

    def test_attached_head_gradient_save_load(self):
        data = stats()
        model = EpisodeHead(data, .1)
        value = torch.randn((1, 32), requires_grad=True, dtype=torch.float64)
        goals = decode([example(0)], 3)
        w = torch.ones(1, dtype=torch.float64)
        self.assertTrue(torch.autograd.gradcheck(lambda x: model.objective(x, goals, w),
                                                (value,), fast_mode=True))
        model.objective(value, goals, w).mean().backward()
        self.assertGreater(float(value.grad.norm()), 0.)
        self.assertEqual(float(model.weight.grad[:, [1, 2, 4, 5, 6, 7, 8]].norm()), 0.)
        with tempfile.TemporaryDirectory() as tmp:
            f = Path(tmp) / "model.npz"
            model.save(f)
            copy = EpisodeHead.load(f, data)
            torch.testing.assert_close(model(value), copy(value))
        with torch.no_grad():
            measure = Metrics(model, data)
            measure.add(value, goals)
            report = measure.report()
        self.assertEqual(report["outcome"]["final"]["confusion"][1][1], 1)
        self.assertEqual(report["board"][HORIZONS[2]]["observed"], 0)

    def test_gradient_budget_and_independent_score_parameters(self):
        left, right = [torch.tensor([1., 2.], requires_grad=True) for _ in range(2)]
        old = torch.tensor([3., 4.])
        base = torch.tensor([2.], requires_grad=True)
        left.grad = old.clone()
        base.grad = torch.ones(1)
        right.grad = torch.tensor([4., -3.])
        self.assertEqual(trunk_share(0), 0.)
        self.assertEqual(trunk_share(WARMUP_STEPS), TRUNK_SHARE)
        self.assertLess(trunk_share(1), TRUNK_SHARE)
        self.assertGreater(trunk_share(1), 0.)
        add_gradients([left], [right], trunk_share(0))
        torch.testing.assert_close(left.grad, old)
        result = add_gradients([left, base], [right, torch.tensor([1.])])
        self.assertAlmostEqual(result["cosine"], 0., places=6)
        self.assertAlmostEqual(float((left.grad-old).norm()/old.norm()), TRUNK_SHARE, places=5)
        self.assertEqual(base.grad.item(), 1.)
        with self.assertRaises(ValueError):
            add_gradients([left], [torch.tensor([1.])])

    def test_whole_pass_rejects_duplicate_jobs(self):
        stream = FullPass.__new__(FullPass)
        stream.groups = [[0]]
        stream.trace = []
        stream.head = EpisodeHead(stats(), .1)
        stream.optimizer = torch.optim.Adam(stream.head.parameters())
        stream.seen = {0}
        with self.assertRaisesRegex(ValueError, "Repeated"):
            stream.step([], 0)


if __name__ == "__main__":
    unittest.main()
