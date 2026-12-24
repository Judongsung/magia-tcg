import importlib.util
import json
from pathlib import Path
import sys
import tempfile
import unittest

import numpy as np

sys.path.insert(0, str(Path(__file__).parent / "reinforcement"))


def row(result, replay, owner=1):
    return dict(owner=owner, result=dict(winner=result), replay=dict(result=dict(winner=replay)),
                split="train", original=0, alternative=2, scores=[.5, .2, 0.],
                arms=[[1, .1], [0, 0], [-1, .1]], shared=[.3, -.2])


class PreferenceBudgetTest(unittest.TestCase):
    def test_archetype_coverage_uses_two_pair_training_counts_across_kinds(self):
        from plan_preferences import allocate
        from preference.filters import archetypes

        groups = archetypes()
        self.assertEqual(groups["deck-bloodline"], groups["hellfire-natalia"])
        entries = [dict(matchId=1, strategy="deck-bloodline", kind="a", split="train", twoPairWeight=.5),
                   dict(matchId=2, strategy="new-deck", kind="b", split="validation", twoPairWeight=1)]
        offers = [dict(matchId=i, kind=k, step=1, alternative=2, probability=p, strategy=s)
                  for i, k in [(3, "b"), (4, "a")] for s, p in [("hellfire-natalia", .4), ("new-deck", .1)]]
        inventory = dict(offers=offers, supply=dict(a=1, b=1))
        targets = dict(a=2, b=2)
        standard, deficits = allocate(entries, inventory, targets)
        balanced, after = allocate(entries, inventory, targets, groups=groups, group_target=2)
        self.assertEqual(deficits, after)
        self.assertEqual(standard[0]["strategy"], "hellfire-natalia")
        self.assertEqual([r["strategy"] for r in balanced], ["new-deck", "hellfire-natalia"])

    def test_budget_tracks_two_pair_deficits_and_rotates_strategies(self):
        from plan_preferences import allocate

        entries = [dict(matchId=i, kind="a", split=split, twoPairWeight=w)
                   for i, (split, w) in enumerate([("train", .5), ("validation", 1), ("train", 0)])]
        offers = [dict(matchId=n, kind=k, step=1, alternative=2, probability=p, strategy=s)
                  for n, k, s, p in [(3, "a", "x", .3), (4, "b", "x", .4), (5, "b", "x", .3),
                                     (6, "b", "y", .1), (7, "c", "x", .2), (4, "a", "x", .5)]]
        inventory = dict(offers=offers, supply=dict(a=2, b=3, c=1))
        targets = dict(a=2, b=2, c=0)
        picks, gaps = allocate(entries, inventory, targets)
        self.assertEqual(gaps, dict(a=1, b=2, c=0))
        self.assertEqual([p["matchId"] for p in picks], [4, 3, 6, 5])
        self.assertEqual(allocate(entries, dict(inventory, offers=offers[::-1]), targets)[0], picks)
        self.assertFalse(allocate(entries, inventory, dict(a=1, b=0, c=0))[0])
        with self.assertRaisesRegex(ValueError, "overlaps"):
            allocate(entries, dict(inventory, offers=[dict(offers[0], matchId=1)]), targets)

    def test_previous_collision_excludes_only_the_same_decision_pair(self):
        from plan_preferences import allocate

        skipped = dict(matchId=1, kind="a", step=2, alternative=3, probability=.4, strategy="deck")
        other = dict(skipped, step=4, probability=.2)
        picks, gaps = allocate([], dict(offers=[skipped, other], supply=dict(a=1, b=0)),
                               dict(a=2, b=2), [skipped])
        self.assertEqual(picks, [other])
        self.assertEqual(gaps["b"], 2)


class MirroredTest(unittest.TestCase):
    def test_repeat_counts_separate_all_ties_from_cancelling_outcomes(self):
        from preference.reliability import summarize

        matrix = np.array([[1, 1, 1, -1], [1, 0, -1, 0], [0, 0, 0, 0], [-1, 0, 0, -.5]])
        stats = summarize(matrix)
        self.assertEqual(stats["positions"], dict(same=1, tied=2, opposite=1))
        self.assertEqual(stats["pairs"], dict(same=4, tied=8, opposite=4))
        self.assertEqual(stats["agreement"], .5)
        self.assertEqual(stats["meanDelta"], .5/16)
        self.assertEqual(stats["noSignal"], 1)
        self.assertEqual(stats["bothDirections"], 2)
        self.assertEqual(stats["halves"]["cross"], dict(same=1, tied=2, opposite=1))
        self.assertEqual(stats["halves"]["originalOnKept"], dict(same=0, tied=1, opposite=2))
        self.assertEqual(stats["halves"]["majorityOnKept"], dict(same=1, tied=1, opposite=1))
        self.assertIsNone(summarize(np.zeros((3, 4)))["agreement"])

    def test_repeats_reject_changed_label_or_reused_random_stream(self):
        from hashlib import sha256
        from preference.reliability import read_rounds

        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp)
            config = dict(rounds=2, pairs=1)
            (folder / "config.json").write_text(json.dumps(config))
            item = dict(matchId=8, seed=42, turn=2, tier="medium", step=5, sameSource=False,
                        actions=[{}, {}], owner=1, label=-1, points=-1, aligned=1,
                        paths=[dict(result=dict(winner=w), unknown=[]) for w in (1, 0)])

            def run(**changes):
                digests = []
                for i in (0, 1):
                    record = dict(item, round=i, seeds=dict(battle=5+i, policy=7+i))
                    if i:
                        record.update(changes)
                    raw = json.dumps(record).encode()
                    digests.append(sha256(raw).hexdigest())
                    (folder / f"round-{i}.jsonl").write_bytes(raw)
                manifest = dict(identity=config, checksums=digests)
                (folder / "complete.json").write_text(json.dumps(manifest))
                return read_rounds(folder)

            np.testing.assert_array_equal(run()[1], [[1, 1]])
            for change in (dict(seeds=dict(battle=5, policy=8)), dict(aligned=-1), dict(label=1), dict(seed=7)):
                with self.assertRaises(ValueError):
                    run(**change)

    def test_pairs_keep_opening_side_fixed_and_attribute_the_first_move_to_the_correct_model(self):
        from preference.summarize import report

        def game(points, owner, player, action):
            entry = dict(step=1, turn=1, owner=player, action=dict(type=action))
            return dict(tier="small", owner=owner, points=points, actions=[entry], unknown=[[], []],
                        match=dict(stateHash="same"))

        # For start 1, the corrected policy is the second of the two records.
        groups = [[game(1, 0, 0, "summon"), game(1, 0, 1, "attack"),
                   game(0, 1, 0, "summon"), game(1, 1, 1, "cast")]]
        stats = report(groups)
        self.assertEqual(stats["rate"], .75)
        self.assertEqual(stats["changedPaths"], 1)
        self.assertEqual(stats["firstChange"], [dict(before="attack", after="cast", count=1, byPairPoints={2: 1})])
        groups[0][2]["points"] = 1
        with self.assertRaisesRegex(ValueError, "identical"):
            report(groups)


@unittest.skipUnless(importlib.util.find_spec("torch"), "Requires PyTorch")
class PreferenceTest(unittest.TestCase):
    def test_archive_filters_only_training_and_keeps_validation_collisions(self):
        from optimizer import checksum
        from preference.examples import load
        from preference.filters import matches

        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp)
            block = folder / "pairs-0.jsonl"
            source = folder / "source.json"
            base = dict(row(0, 1), points=1, kind="attack-timing", tags=["attack", "cast"])
            collapsed = dict(base, arms=[[1, .1], [0, 0], [1, .1]])
            items = [base, dict(base, tags=["attack", "summon"]), collapsed,
                     dict(collapsed, split="validation", kind="placement", tags=["summon"])]
            block.write_text("".join(json.dumps(dict(item, id=str(i), seed=i)) + "\n"
                                     for i, item in enumerate(items)), encoding="utf8")
            source.write_text(json.dumps(dict(version=1, count=len(items), policy="new", origin=dict(policy="old"))))
            digest = checksum(source)
            marker = dict(digest=digest, offset=0, size=len(items), checksum=checksum(block))
            manifest = dict(digest=digest, markers=[marker], collisions=["2", "3"])
            (folder / "complete.json").write_text(json.dumps(manifest))
            kinds, tags = ["placement", "attack-timing"], ["attack", "cast"]
            self.assertTrue(matches(base, kinds, tags))
            self.assertFalse(matches(items[1], kinds, tags))
            self.assertFalse(matches(base, ["attacker"], tags))
            rows, meta, _ = load(folder, kinds=kinds, tags=tags)
            self.assertEqual([x.split for x in rows], ["train", "train", "validation"])
            self.assertEqual([x.weight for x in rows], [1, 0, 1])
            self.assertEqual(meta["selection"]["informative"], 1)
            self.assertEqual(meta["origin"]["collisions"], {"train": 1, "validation": 1})
            with self.assertRaisesRegex(ValueError, "No informative"):
                load(folder, kinds=["placement"])
            (folder / "complete.json").write_text(json.dumps(dict(manifest, collisions=[])))
            with self.assertRaisesRegex(ValueError, "indistinguishable"):
                load(folder)

    def test_two_pair_labels_only_use_training_repeats_and_preserve_candidate_inputs(self):
        from optimizer import checksum
        from preference.examples import load

        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp)
            repeats = folder / "repeat"
            repeats.mkdir()
            cases = [(1, 1), (-1, -1), (1, 0), (0, -1), (1, -1), (0, 0)]
            records, rounds = [], [[], []]
            for i, votes in enumerate(cases):
                keys = dict(seed=i+1, step=8, matchId=i+1, owner=1, turn=2, tier="small")
                acts = [dict(type="attack"), dict(type="cast"), dict(type="summon")]
                source = dict(row(1, 0), points=-1, actions=acts, group=[0, 1, 2])
                records.append(dict(source, **keys))
                for j, vote in enumerate(votes):
                    a, b = int(vote < 0), int(vote > 0)
                    rounds[j].append(dict(**keys, round=j, seeds=dict(battle=8+j, policy=5+j), label=-1,
                                          paths=[dict(result=dict(winner=w), unknown=[]) for w in (a, b)],
                                          points=vote, aligned=-vote, actions=[acts[0], acts[2]], sameSource=False))
            records += [dict(row(0, 1), points=1, split="validation", seed=20), dict(row(1, 1), points=0, seed=21)]

            def write(path, payload):
                path.write_text(json.dumps(payload), encoding="utf8")
                return checksum(path)

            def lines(path, rows):
                path.write_text("".join(json.dumps(item) + "\n" for item in rows), encoding="utf8")
                return checksum(path)

            digest = write(folder / "source.json", dict(version=1, policy="base", count=len(records)))
            marker = dict(offset=0, size=len(records), digest=digest, checksum=lines(folder / "pairs-0.jsonl", records))
            collection = write(folder / "complete.json", dict(digest=digest, markers=[marker]))
            identity = dict(policy="base", dataset=collection, rounds=3, pairs=len(cases))
            write(repeats / "config.json", identity)
            checks = [lines(repeats / f"round-{i}.jsonl", group) for i, group in enumerate(rounds)]
            # No file for the held-out round: loading the two labels must still succeed.
            write(repeats / "complete.json", dict(identity=identity, checksums=checks+["held-out"]))
            base, _, _ = load(folder)
            data, meta, _ = load(folder, repeats)
            self.assertEqual(meta["pairLabels"]["checksums"], checks)
            self.assertEqual([r.weight for r in data], [1, 1, .5, .5, 0, 0, 1, 0])
            self.assertEqual([r.direction[2] for r in data], [1, -1, 1, -1, 0, 0, 1, 0])
            for left, right in zip(base, data, strict=True):
                for name in ("shared", "actions", "logits"):
                    np.testing.assert_array_equal(getattr(left, name), getattr(right, name))
            for group in rounds:
                group[0]["actions"].reverse()
            wrong = [lines(repeats / f"round-{i}.jsonl", group) for i, group in enumerate(rounds)]
            write(repeats / "complete.json", dict(identity=identity, checksums=wrong+["held-out"]))
            with self.assertRaisesRegex(ValueError, "original decision"):
                load(folder, repeats)

    def test_preference_uses_deciding_seat_and_outcome_never_enters_inputs(self):
        from preference.examples import example
        ref = example(dict(row(1, 0), points=-1))
        for a, b, owner, delta in [(0, 1, 1, 1), (0, 1, 0, -1), (None, 1, 1, .5), (1, None, 1, -.5), (0, 0, 1, 0)]:
            other = example(dict(row(a, b, owner), points=delta))
            for name in ("shared", "actions", "logits"):
                np.testing.assert_array_equal(getattr(ref, name), getattr(other, name))
            self.assertEqual(other.weight, abs(delta))
            np.testing.assert_array_equal(other.direction, np.sign(delta) * np.array([-1, 0, 1]))
        with self.assertRaises(ValueError):
            example(dict(row(0, 1), points=-1))
        with self.assertRaises(ValueError):
            example(dict(row(0, 1), points=1, alternative=0))

    def test_full_candidate_kl_masks_padding_and_ties_have_no_ranking_gradient(self):
        import torch
        from preference.examples import example
        from preference.fit import pack, losses
        from preference import head
        tied = example(dict(row(1, 1), points=0))
        won = example(dict(row(0, 1), points=1, scores=[.5, 0], arms=[[1, .1], [-1, .1]], alternative=1))
        scale = head.scalers([tied, won], 1)
        tensors = [torch.tensor(x) for x in head.initialize(scale, 1, np.random.default_rng(3))]
        batch = pack([tied, won], scale, 1, "cpu")
        batch[2].requires_grad_()
        pair, kl, scores = losses(tensors, batch, .5)
        np.testing.assert_allclose(kl.detach(), 0., atol=1e-7)
        np.testing.assert_allclose(pair.detach(), [0., np.logaddexp(0., .5)], atol=1e-6)
        pair.sum().backward()
        np.testing.assert_allclose(batch[2].grad[0], 0.)
        self.assertEqual(batch[2].grad[1, 2], 0)
        # Alter the third, unpaired action of the tied state only.
        batch[0][0, 1] = 3.
        tensors[-1] += .2
        pair, kl, scores = losses(tensors, batch, .5)
        self.assertGreater(kl[0].item(), 0)
        self.assertEqual(pair[0].item(), 0)

    def test_scale_and_export_ignore_validation_and_round_trip_every_candidate(self):
        import torch
        from preference.examples import example
        from preference import head
        from preference.fit import pack
        train = [example(dict(row(1, 0), points=-1)), example(dict(row(0, 1), points=1, shared=[1, 2]))]
        scaling = head.scalers(train, 1)
        rng = np.random.default_rng(5)
        params = head.initialize(scaling, 1, rng)
        params[1][:] = rng.normal(size=params[1].shape)
        params[2][:] = .1
        x, s, base, _, _ = pack(train, scaling, 1, "cpu")
        expected = base + head.forward([torch.tensor(p) for p in params], x, s)
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "head.json"
            head.export(path, params, scaling, 1, "base")
            with self.assertRaises(ValueError):
                head.predictor(path, "other")
            predict, _ = head.predictor(path, "base")
            actual = predict(base.numpy(), np.stack([t.actions for t in train]), np.stack([t.shared for t in train]))
            np.testing.assert_allclose(expected, actual, atol=1e-5)

    def test_restore_rejects_changed_block_or_repeated_fixture(self):
        from optimizer import checksum
        from preference.examples import load
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            metadata = root / "source.json"
            metadata.write_text(json.dumps(dict(version=1, count=2)))
            digest = checksum(metadata)
            block = root / "pairs-0.jsonl"
            block.write_text((json.dumps(dict(row(0, 1), points=1, seed=1)) + "\n") * 2)
            marker = dict(offset=0, size=2, digest=digest, checksum=checksum(block))
            (root / "complete.json").write_text(json.dumps(dict(digest=digest, markers=[marker])))
            with self.assertRaisesRegex(ValueError, "Duplicate"):
                load(root)
            block.write_text("")
            with self.assertRaisesRegex(ValueError, "Invalid pair block"):
                load(root)
