"""Small CPU-only checks for the same-turn auxiliary heads, no E31 assets required."""
from pathlib import Path
import sys
import tempfile
import unittest

import numpy as np
import torch

sys.path.insert(0, str(Path(__file__).resolve().parent / "reinforcement"))
from turnDifference import data, loss, probe, research

SCHEMA = dict(fields=["a", "b", "c"], classes=["continue", "win", "loss", "draw"])


def row(i, channels=(0, 2, None), end="continue", count=3):
    common = {k: i for k in data.IDENTITY}
    common.update(source="base", count=count, batch=str(i), id=str(i))
    other = channels if end == "continue" else None

    return dict(common, pair=[2, 0], mana=2, ready=1, branches=[
        dict(values=[2, 2, 3], end="continue", first=dict(kind="cast", cost=1)),
        dict(values=other, end=end, first=dict(kind="summon", cost=2))])


def example():
    a, b, c = row(1), row(2, end="win"), row(3, (6, 2, 4))
    records = [a, b, c, dict(a, source="risk")]

    return data.align(SCHEMA, [c, a, b], data.TRAIN, records, [0, 3, 6, 9, 12])


class TurnDifferenceTest(unittest.TestCase):
    def setUp(self):
        torch.set_num_threads(1)
        torch.use_deterministic_algorithms(True)
        self.hidden = torch.tensor(np.random.default_rng(0).normal(size=(12, 32)), requires_grad=True)

    def test_join_masks_and_swap(self):
        rows = example()
        np.testing.assert_array_equal(rows.pair, [[2, 0], [5, 3], [8, 6]])
        np.testing.assert_array_equal(rows.mask, [[1, 1, 0], [0, 0, 0], [1, 1, 1]])
        np.testing.assert_array_equal(rows.delta, [[-2, 0, 0], [0, 0, 0], [4, 0, 1]])
        self.assertEqual(rows.end[1].tolist(), [0, 1])
        flipped = [dict(v, pair=v["pair"][::-1], branches=v["branches"][::-1]) for v in rows.rows]
        rev = data.align(SCHEMA, flipped, data.TRAIN, rows.rows, [0, 3, 6, 9])
        np.testing.assert_array_equal(rev.delta, -rows.delta)
        scale, active = data.scaling(rows.delta, rows.mask)
        self.assertAlmostEqual(scale[0], np.mean(np.log1p([2, 4])**2)**.5)
        self.assertEqual(active.tolist(), [True, False, True])
        model = loss.Forecast(32, 3, 4, .1)
        values = []
        for data_set in [rows, rev]:
            diff, end = model(self.hidden[data_set.pair])
            y, mask = loss.normalized_targets(data_set, scale, active)
            values.append((diff, end, sum(loss.losses(diff, end, y, mask, torch.from_numpy(data_set.end)))))
        torch.testing.assert_close(values[0][0], -values[1][0])
        torch.testing.assert_close(values[0][1].flip(1), values[1][1])
        torch.testing.assert_close(values[0][2], values[1][2])

    def test_errors(self):
        r = row(1)
        for changed in [[], [r, r], [dict(r, stateHash="bad")], [dict(r, pair=[0, 0])],
                        [dict(r, pair=[0, 3])], [dict(r, skipped="sampled")],
                        [row(1, (1, np.inf, 3))], [dict(r, branches=r["branches"][:1])]]:
            with self.assertRaises(ValueError):
                data.align(SCHEMA, changed, data.TRAIN, [r], [0, 3])
        skip = dict(row(2), skipped="limit", branches=[dict(incomplete=True), r["branches"][0]])
        ok = data.align(SCHEMA, [skip, r], data.TRAIN, [r, skip], [0, 3, 6])
        self.assertEqual(ok.skipped, {"limit": 1})
        self.assertEqual(len(ok.rows), 1)

    def test_training_only_calibration_and_validation_skips(self):
        sample = example()
        fixed = self.hidden[:9].detach().numpy()
        before = torch.random.get_rng_state()
        calibrated = loss.calibrate(sample, fixed, 8)
        self.assertTrue(torch.equal(before, torch.random.get_rng_state()))
        self.assertAlmostEqual(sum(calibrated["prior"]), 1.)
        self.assertTrue(all(p > 0 for p in calibrated["prior"]))
        self.assertEqual(calibrated["rate"], min(calibrated["trials"], key=lambda r:r["trace"][-1]["aux"])["rate"])
        self.assertEqual(calibrated, loss.calibrate(sample, fixed, 8))
        a, b, c = row(1), row(2), row(3)
        rows = [a, dict(b, skipped="sampled"), dict(c, skipped="no-pair")]
        result = data.align(SCHEMA, rows, data.VALIDATION, [a, b, c], [0, 3, 6, 9])
        self.assertEqual(result.skipped, {"sampled": 1, "no-pair": 1})

    def test_turn_research_threshold_is_independent_of_match_eligibility(self):
        decisions = dict(A=dict(tactics=164), B=dict(tactics=164), qualified=[])
        cases = [dict(passed={m: i < 164 for m in "AB"}) for i in range(198)]
        turns = []
        for i in range(246):
            label = "immediate" if i < 6 else "delayed" if i < 11 else "won" if i < 41 else "ended"
            for model in "AB":
                turns.append(dict(kind="validation", id=str(i), model=model, seed=i % 69, step=i+1, owner=0,
                                  stateHash=str(i), candidateHash=str(i), status=label))
        result = research.compare(turns, decisions, cases)
        self.assertFalse(result["researchPassed"])
        self.assertEqual(result["netRateCI95"], [0., 0.])
        turns[-1]["status"] = "won"
        result = research.compare(turns, decisions, cases)
        self.assertTrue(result["researchPassed"])
        self.assertFalse(result["playMatches"])
        self.assertAlmostEqual(result["netRateDelta"], 1/246)
        turns[-1]["stateHash"] = "changed"
        with self.assertRaises(ValueError):
            research.compare(turns, decisions, cases)

    def test_gradients_and_checkpoint(self):
        rows = example()
        x = self.hidden
        aux = loss.TurnObjective(rows, x[:9].detach().numpy(), 8, loss.RATES[0])
        self.assertEqual(sum(v.numel() for v in loss.Forecast(32, 24, 4, .1).parameters()), 900)
        def fn(h):
            pred, result = aux.model(h)
            return sum(loss.losses(pred, result, aux.target, aux.mask, aux.outcomes))

        self.assertTrue(torch.autograd.gradcheck(fn, (x[rows.pair],), fast_mode=True))
        zero = torch.zeros_like(x, requires_grad=True)
        fn(zero[rows.pair]).backward()
        self.assertTrue(torch.isfinite(zero.grad).all())
        before = aux.model.board.detach().clone()
        y = aux.compute(x, 0, {}, {"shared": x})
        y.backward()
        self.assertGreater(float(x.grad.norm()), 0.)
        self.assertEqual(float(x.grad[[1, 4, 7, 9, 10, 11]].abs().sum()), 0.)
        aux.update(0)
        self.assertFalse(torch.equal(before, aux.model.board))
        self.assertEqual(len(aux.diagnostics), 1)
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "saved.npz"
            aux.save(path)
            model, scale, active = loss.restore(path, rows)
            torch.testing.assert_close(model(x[rows.pair]), aux.model(x[rows.pair]))
            saved = probe.evaluate(rows, x, model, scale, active, {"e31Ridge":np.zeros_like(rows.delta)}, rows)
            self.assertEqual(saved["outcomes"]["win"]["count"], 1)
            self.assertIsNone(saved["fields"]["b"])
            self.assertTrue(np.isfinite(saved["trainPrior"]["endLoss"]))
            self.assertAlmostEqual(saved["all"]["joint"]["fieldMean"],
                                   np.mean([v for v in saved["fields"].values() if v is not None]))

    def test_immediate_is_diagnostic_only(self):
        rows = example()
        rows.rows[0]["branches"][0]["direct"] = [2, 2, 3]
        rows.rows[0]["branches"][1]["direct"] = [2, 2, None]
        result = probe.immediate_report(rows, rows.delta, rows.mask, np.ones(3))
        self.assertEqual(result["rows"], 1)
        self.assertEqual(result["observed"], 2)
        self.assertEqual(result["delayedOnly"], 1)
        self.assertEqual(result["error"], result["zero"])

    def test_ten_batches_and_terminal_only_slice(self):
        rows = [row(k, (k, 2, 4), "loss" if k == 9 else "continue") for k in range(10)]
        y = data.align(SCHEMA, rows, data.TRAIN, rows, np.arange(11) * 3)
        report = probe.cross_validate(y, np.ones((30, 32)))
        self.assertEqual(report["quiet"]["positions"], 9)
        self.assertAlmostEqual(report["all"]["frozen"]["mean"], report["all"]["zero"]["mean"])
        out = loss.losses(torch.zeros(1, 3), torch.zeros(1, 2, 4), torch.zeros(1, 3),
                          torch.zeros(1, 3, dtype=torch.bool), torch.tensor([[2, 1]]))
        self.assertEqual(float(out[0]), 0.)
        self.assertAlmostEqual(float(out[1]), np.log(4), places=6)


if __name__ == "__main__":
    unittest.main()
