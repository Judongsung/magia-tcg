import importlib.util
import json
from pathlib import Path
import sys
import tempfile
import unittest

import numpy as np

sys.path.insert(0, str(Path(__file__).parent / "reinforcement"))


def outcome(left, right):
    return dict(paths=[dict(result=dict(winner=w)) for w in (left, right)], points=left-right)


def case(i, seed=1, split="train"):
    keys = dict(id=str(i), seed=seed, matchId=1, step=i, turn=2, owner=0, original=0, alternative=1)
    position = dict(keys, actions=[dict(type="attack"), dict(type="end-turn")], split=split)
    row = dict(position, randomState=42, scores=[0., 1.], arms=[[1., .5], [0., .5]], shared=[.1, .2])
    repeats = [dict(outcome(0, 1), seeds=dict(policy=10, battle=11)),
               dict(outcome(1, 1), seeds=dict(policy=20, battle=21))]
    label = dict(keys, **outcome(1, 0), randomState=42, repeats=repeats, vote=-.5)

    return row, label, position


class MultiplePreferences(unittest.TestCase):
    def test_personal_turn_bands_share_both_start_orders(self):
        from preference.examples import turn_band
        for own, expected in [(1, 0), (4, 0), (5, 1), (7, 1), (8, 2), (20, 2)]:
            for turn in (2 * own - 1, 2 * own):
                self.assertEqual(turn_band(turn), expected)
        for invalid in (None, 0, -1, 3.5, True):
            with self.assertRaises(ValueError):
                turn_band(invalid)

    def test_rank_shares_preserve_order_ties_validation_and_fixture_mass(self):
        from dataclasses import replace
        from preference.examples import reweight_turns, turn_band
        from preference.multigame import labeled_example
        base = labeled_example(*case(3))
        rows = [replace(base, case_id=str(i), turn=turn, weight=weight, mass=mass)
                for i, (turn, weight, mass) in enumerate([
                    (8, 1., .25), (10, .5, .25), (3, .5, .25), (17, 0., .25), (15, 1., 1.)])]
        rows.insert(1, replace(base, case_id="validation", split="validation", weight=1.))
        before = [(r.case_id, r.mass, r.weight) for r in rows]
        adjusted, bands = reweight_turns(rows, [25, 35, 40])
        self.assertEqual([(r.case_id, r.mass) for r in rows], [(r.case_id, r.mass) for r in adjusted])
        self.assertEqual(before, [(r.case_id, r.mass, r.weight) for r in rows])
        self.assertIs(adjusted[1], rows[1])
        self.assertEqual(adjusted[4].weight, 0.)
        self.assertEqual(adjusted[0].weight, adjusted[3].weight * 2)
        self.assertEqual(bands["8+"]["rows"], 2)
        self.assertEqual(bands["8+"]["informative"], 1)
        totals = [sum(r.weight*r.mass for r in adjusted if r.split == "train" and turn_band(r.turn) == band)
                  for band in range(3)]
        np.testing.assert_allclose(totals, 1.5 * np.array([.25, .35, .40]))

    def test_rank_shares_reject_missing_signal_or_invalid_targets(self):
        from preference.examples import reweight_turns
        for shares in ([25, 35], [25, 35, 20], [0, 60, 40], [-5, 65, 40], [25, 35, float("nan")]):
            with self.assertRaisesRegex(ValueError, "shares"):
                reweight_turns([], shares)
        with self.assertRaisesRegex(ValueError, "signal"):
            reweight_turns([], [25, 35, 40])

    def test_merge_reuses_overlapping_cases_and_keeps_validation_untouched(self):
        from optimizer import checksum
        from preference.examples import example
        from preference.multigame import merge, FORMAT, POSITION_FORMAT
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            positions, labels, cache = [root / name for name in ("positions", "labels", "cache")]
            for folder in (positions, labels, cache):
                folder.mkdir()

            def save(path, *values):
                path.write_text("".join(json.dumps(v) + "\n" for v in values))
                return checksum(path)

            initial = case(2)
            row, label, position = case(3)
            for data in (initial[1], label):
                data["recorded"] = data["original"]
            files = {
                "positions.jsonl": save(positions / "positions.jsonl", initial[2], position),
                "index.jsonl": save(positions / "index.jsonl", dict(initial[2], recorded=0), dict(position, recorded=0)),
            }
            identity = save(positions / "manifest.json", dict(format=POSITION_FORMAT, files=files, count=2))
            shared = dict(policy="p", catalog="c", schedule="s", temperature=.5, rawWidth=1)
            config = dict(shared, format=FORMAT, prior="prior", positions=identity, count=1, reused=1, rounds=2)
            digest = save(labels / "source.json", config)
            save(cache / "source.json", config)
            marker = dict(digest=digest, offset=0, size=1, informative=1, effective=1,
                          inputs=save(cache / "pairs-0.jsonl", row),
                          checksum=save(labels / "labels-0.jsonl", label))
            save(labels / "complete.json", dict(digest=digest, markers=[marker]))
            prior = example(dict(initial[0], result=dict(winner=1), replay=dict(result=dict(winner=0)), points=1))
            valid = example(dict(case(6, 2, "validation")[0], result=dict(winner=1),
                                 replay=dict(result=dict(winner=0)), points=1))
            meta = dict(shared, origin=dict(archive="prior"), pairLabels={})
            original = ([prior, valid], meta, "digest")
            merged, report, _ = merge(original, positions, labels, cache)
            self.assertEqual([x.case_id for x in merged], ["2", "6", "3"])
            self.assertEqual([x.mass for x in merged], [.5, 1., .5])
            self.assertEqual(report["multiple"]["effective"], 1)
            save(cache / "pairs-0.jsonl", initial[0])
            with self.assertRaisesRegex(ValueError, "Checksum"):
                merge(original, positions, labels, cache)

    def test_replay_vote_alone_sets_direction_and_weight(self):
        from preference.multigame import labeled_example
        row, label, position = case(3)
        item = labeled_example(row, label, position)
        self.assertEqual(item.weight, .5)
        np.testing.assert_array_equal(item.direction, [1., -1.])
        label["repeats"][1].update(outcome(1, 0))
        label["vote"] = 0.
        item = labeled_example(row, label, position)
        self.assertEqual(item.weight, 0.)
        np.testing.assert_array_equal(item.direction, [0., 0.])
        label.update(outcome(1, 1))
        with self.assertRaisesRegex(ValueError, "Incomplete"):
            labeled_example(row, label, position)

    def test_two_positions_with_one_seed_are_not_interchangeable(self):
        from preference.multigame import labeled_example
        row, label, position = case(3)
        with self.assertRaisesRegex(ValueError, "Mismatched"):
            labeled_example(row, case(4)[1], position)
        with self.assertRaisesRegex(ValueError, "Mismatched"):
            labeled_example(row, label, dict(position, split="validation"))
        with self.assertRaisesRegex(ValueError, "vote"):
            labeled_example(row, dict(label, vote=1.), position)
        label["repeats"][1]["seeds"] = label["repeats"][0]["seeds"]
        with self.assertRaisesRegex(ValueError, "random stream"):
            labeled_example(row, label, position)

    def test_mass_per_game_includes_ties_and_does_not_cross_validation(self):
        from preference.examples import example
        from preference.multigame import balance, labeled_example
        training = [labeled_example(*case(i, seed)) for i, seed in [(2, 1), (3, 1), (7, 2)]]
        training[0].weight = 0.
        valid = example(dict(case(3, 3, "validation")[0], result=dict(winner=0),
                             replay=dict(result=dict(winner=1)), points=-1))
        self.assertEqual(balance(training + [valid]), dict(games=2, perGame={1: 1, 2: 1}))
        self.assertEqual([e.mass for e in training], [.5, .5, 1.])
        self.assertEqual(valid.mass, 1.)
        valid.seed = 1
        with self.assertRaisesRegex(ValueError, "overlapping"):
            balance(training + [valid])

    @unittest.skipIf(importlib.util.find_spec("torch") is None, "requires PyTorch")
    def test_equal_game_mass_preserves_scalers_and_gradients_when_repeating_decisions(self):
        from copy import deepcopy
        from preference import head
        from preference.fit import gradients, pack
        from preference.multigame import labeled_example
        a, b = [labeled_example(*case(3, i)) for i in (1, 2)]
        a.shared += 1.
        a.actions[0, 0] += .5
        small = [a, b]
        large = [deepcopy(a) for _ in range(4)] + [b]
        for row in large[:-1]:
            row.mass = .25
        scale = head.scalers(small, 1)
        for pair, other in zip(scale, head.scalers(large, 1), strict=True):
            for x, y in zip(pair, other, strict=True):
                np.testing.assert_allclose(x, y)
        params = head.initialize(scale, 1, np.random.default_rng(6))
        params[-1] += .4

        def update(rows):
            data = pack(rows, scale, 1, "cpu")
            return gradients(params, data, .5, np.mean([r.mass*r.weight for r in rows]),
                             "cpu", np.mean([r.mass for r in rows]))

        for first, second in zip(update(small), update(large), strict=True):
            np.testing.assert_allclose(first, second, atol=1e-6)
