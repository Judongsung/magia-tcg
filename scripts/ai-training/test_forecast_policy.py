"""Small tests of the E34 reward, input isolation, PPO update and JS reader."""
import base64
from copy import deepcopy
import gzip
import io
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from contextlib import redirect_stdout

import numpy as np
import torch

sys.path.insert(0, str(Path(__file__).resolve().parent / "reinforcement"))
from forecastPolicy.records import encode_forecasts, load_shard, returns, Rollouts, sha, STATE_WIDTH
from forecastPolicy.fit import Utility, evaluate, fit
from forecastPolicy.drift import Drift, stop_before_update
from forecastPolicy.report import compare, games as check_games, evaluation_stamp

DTYPE = torch.float64


def predictor():
    rng = np.random.default_rng(90)

    return dict(epsilon=np.array(.5), weight=rng.normal(size=(32, 87)), bias=rng.normal(size=87))


def source():
    data = predictor()
    head = {k: torch.from_numpy(v) for k, v in data.items()}
    rng = np.random.default_rng(66)
    games = []
    for i in range(2):
        rows = []
        actions = []
        for j, count in enumerate([3, 7, 2, 8]):
            raw = rng.normal(size=(count, 33)).astype("<f4")
            scores = raw[:, 0].astype(float) / .5
            selected = scores.argmax()
            lp = scores[selected] - np.logaddexp.reduce(scores)
            owner = j % 2
            actions.append(dict(owner=owner))
            rows.append(dict(owner=owner, step=j+1, selected=int(selected), count=count, sampled=False,
                             cell="group-" + str(owner), oldLogProbability=lp, context=rng.normal(size=STATE_WIDTH).tolist(),
                             inputs=base64.b64encode(raw.tobytes()).decode()))
        match = dict(matchId=i+1, seed=812, startingPlayer=i, deckIds=["a", "b"], result=dict(winner=i), actionCount=4)
        games.append(dict(rows=rows, actions=actions, match=match))
    plan = dict(split="train", smoke=True, temperature=.5, shard=16, schedule=[dict(deckIds=["a", "b"], seed=812)])

    return games, plan, head


def dump(path, obj):
    path.write_text(json.dumps(obj), encoding="utf-8")

    return sha(path.read_bytes())


def sample_run(root):
    (root / "train").mkdir()
    (root / "models").mkdir()
    np.savez(root / "models/episodes.npz", **predictor())
    data = {k: v.tolist() for k, v in predictor().items()}
    hashes = {"models/episodes.npz": sha((root / "models/episodes.npz").read_bytes()),
              "forecast.json": dump(root / "forecast.json", data)}
    games, plan, _ = source()
    plan["inputs"] = dump(root / "inputs.json", hashes)
    digest = dump(root / "train.json", plan)
    encoded = gzip.compress(json.dumps(games).encode())
    file = "0000.json.gz"
    (root / "train" / file).write_bytes(encoded)
    entry = dict(batch=0, file=file, plan=digest, games=2, sha=sha(encoded))
    dump(root / "train/manifest.json", dict(results=[entry], count=2, plan=digest))


class ForecastPolicyTests(unittest.TestCase):
    def setUp(self):
        torch.manual_seed(39)
        torch.set_num_threads(1)

    def test_outcome_signs_and_no_future_leakage(self):
        self.assertEqual(returns([0, 1], 1), [-1, 1])
        self.assertEqual(returns([0, 1], None), [0, 0])
        games, plan, head = source()
        before = load_shard(games, plan, 0, head)
        for record in games:
            record["match"]["result"]["winner"] = 1-record["match"]["result"]["winner"]
        after = load_shard(games, plan, 0, head)
        self.assertTrue(torch.equal(before.inputs, after.inputs))
        self.assertTrue(torch.equal(before.reward, -after.reward))

    def test_per_candidate_probabilities_and_permutation(self):
        head = source()[2]
        raw = torch.randn(5, 32, dtype=DTYPE)
        y = encode_forecasts(raw, head)
        self.assertEqual(y.shape, (5, 119))
        for p in y[:, -15:].split([4, 4, 4, 3], dim=1):
            torch.testing.assert_close(p.sum(1), torch.ones(5, dtype=DTYPE))
        torch.testing.assert_close(encode_forecasts(raw.flip(0), head), y.flip(0))

    def test_invalid_behavior_and_partial_inputs(self):
        for key, value in [("selected", -1), ("count", 5), ("oldLogProbability", -.000001), ("owner", 2)]:
            games, plan, head = source()
            games[0]["rows"][0][key] = value
            with self.assertRaises(ValueError):
                load_shard(games, plan, 0, head)

    def test_exact_start_mask_and_terminal_reward_gradient(self):
        games, plan, head = source()
        batch = load_shard(games, plan, 0, head)
        net = Utility()
        w = torch.ones(len(batch.rows), dtype=DTYPE)
        w[1:] = 0
        stats, _ = evaluate(net, batch, w, True, .5, True)
        self.assertLess(stats[:, -1].max(), 1e-10)
        self.assertEqual(stats[:, 3].sum(), 0)
        g = net.out.weight.grad.clone()
        self.assertGreater(g.norm(), 0)
        net.zero_grad()
        batch.reward.neg_()
        evaluate(net, batch, w, True, .5, True)
        torch.testing.assert_close(g, -net.out.weight.grad)
        with torch.no_grad():
            net.out.weight.fill_(.17)
        x = batch.inputs.clone()
        x[:, -87:] = 0.
        torch.testing.assert_close(net(x, True), net(batch.inputs, False))
        self.assertFalse(torch.equal(net(x, True), net(batch.inputs, True)))

    def test_weighted_divergence_blocks_an_update_that_raw_counts_hide(self):
        rows = [dict(cell="common")] * 9 + [dict(cell="rare")]
        weights = np.array([1/18]*9 + [.5])
        values = np.zeros((10, 5))
        values[-1, 0] = .05
        self.assertIsNotNone(stop_before_update(values, weights))
        measure = Drift(["common", "rare"])
        measure.add(rows, values, weights)
        result = measure.summary()
        self.assertAlmostEqual(result["kl"], .005)
        self.assertAlmostEqual(result["weighted"]["kl"], .025)
        self.assertFalse(result["stable"])
        self.assertAlmostEqual(result["strata"]["rare"]["kl"], .05)

    def test_disallow_corrupt_shards_and_held_out_fitting(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            sample_run(root)
            run = Rollouts(root)
            (root / "train/0000.json.gz").write_bytes(b"bad")
            with self.assertRaises(ValueError):
                run.get(0)
            new = json.loads((root / "train.json").read_bytes())
            new["split"] = "test"
            dump(root / "train.json", new)
            with self.assertRaises(ValueError):
                Rollouts(root)

    def test_training_export_js_equivalence(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            sample_run(root)
            with redirect_stdout(io.StringIO()):
                fit(root)
            mod = Path(__file__).parent / "reinforcement/forecastPolicy/policy.mjs"
            script = """
            const {load, parity} = await import(process.argv[1])
            const root = process.argv[2]
            console.log(JSON.stringify(parity(root, load(root, null))))
            """
            out = subprocess.check_output(["node", "--input-type=module", "-e", script, mod.resolve().as_uri(), tmp])
            result = json.loads(out)
            self.assertEqual(result["decisions"], 8)
            self.assertLess(result["maxError"], 1e-10)

    def test_paired_interval_keeps_both_starts(self):
        records = [dict(seed=s, first=f, points=dict(a=int(f), b=int(not f))) for s in range(5) for f in (True, False)]
        result = compare(records, "a", "b")
        self.assertEqual(result["ci"], [0, 0])
        self.assertEqual(result["pairs"], 5)
        incomplete = deepcopy(records)
        incomplete.pop()
        with self.assertRaises(ValueError):
            compare(incomplete, "a", "b")

    def test_mixing_checkpoints_between_matchups_is_rejected(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            for name in ["fit", "test"]:
                (root / name).mkdir()
            stamp = dict(trainSha="train", epoch=1)
            hashes = {k: dump(root / "fit" / (k + ".json"), stamp) for k in ("control", "forecast")}
            checkpoint = dump(root / "fit/complete.json", hashes)
            dump(root / "fit/report.json", dict(trainSha="train", selected=1))
            dump(root / "parity.json", dict(checkpoint=checkpoint))
            dump(root / "validation.json", dict(parityReport=dict(checkpoint=checkpoint)))
            current = evaluation_stamp(root)
            self.assertEqual(current["checkpoint"], checkpoint)
            dump(root / "train.json", dict(schedule=[dict(seed=12)]))
            plan = dump(root / "test.json", dict(schedule=[dict(seed=13)], split="test"))
            raw = gzip.compress(json.dumps([dict(checkpoint="other")]*2).encode())
            path = "0000.json.gz"
            (root / "test" / path).write_bytes(raw)
            batch = dict(file=path, sha=sha(raw), games=2, plan=plan, batch=0)
            dump(root / "test/manifest.json", dict(plan=plan, count=2, results=[batch]))
            with self.assertRaisesRegex(ValueError, "different pair"):
                check_games(root, checkpoint)
            dump(root / "fit/control.json", dict(trainSha="other", epoch=1))
            with self.assertRaisesRegex(ValueError, "Changed policy"):
                evaluation_stamp(root)


if __name__ == "__main__":
    unittest.main()
