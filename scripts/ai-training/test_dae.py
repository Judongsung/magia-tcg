"""Full-trajectory fitting contracts, independent of the DirectML hardware."""
from copy import deepcopy
import importlib.util
from pathlib import Path
import sys
import tempfile
import unittest

import numpy as np

sys.path.insert(0, str(Path(__file__).parent / "reinforcement"))


def block():
    rng = np.random.default_rng(82)
    lengths = np.array([2, 3, 2, 4, 3, 3, 2, 3, 2])
    return dict(sizes=np.array([3, 2, 2, 2]), starts=np.array([0, 3, 5, 7]),
                seeds=np.array([17, 17, 32, 32]), first=np.array([0, 1, 0, 1]),
                winners=np.array([1, 0, -1, 0]), train=np.array([True, True, False, False]),
                owner=np.array([0, 1, 0, 0, 1, 1, 0, 1, 0]), lengths=lengths,
                codes=np.arange(sum(lengths)) % 3, turn=np.array([1, 2, 3, 2, 3, 2, 11, 19, 20]),
                outOfTurn=np.zeros(len(lengths), bool),
                selected=np.array([0, 1, 1, 3, 1, 0, 1, 1, 0]),
                arms=rng.normal(size=(sum(lengths), 6)).astype(np.float32),
                shared=rng.normal(size=(len(lengths), 4)).astype(np.float32),
                scores=rng.normal(size=sum(lengths)))


@unittest.skipIf(importlib.util.find_spec("torch") is None, "requires PyTorch")
class DirectAdvantage(unittest.TestCase):
    def test_merge_keeps_unnormalized_blocks_in_order_and_fails_closed(self):
        from combine_dae import combine
        from dae.encode import COMPLETE, SOURCE, VERSION, save_json
        from optimizer import checksum

        def write(folder, start, policy="same"):
            folder.mkdir()
            b = block()
            b["seeds"] += start
            target = folder/"block-0.npz"
            np.savez(target, **b)
            save_json(folder/SOURCE, dict(policy=policy, version=VERSION, count=4,
                                          sources=[dict(schedule=folder.name, count=4)]))
            source = checksum(folder/SOURCE)
            marker = dict(offset=0, source=source, seeds=b["seeds"][::2].tolist(),
                          digest=checksum(target), count=4, maxError=0.)
            save_json(folder/COMPLETE, dict(source=source, count=4, markers=[marker]))

        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            a, b, c = root/"a", root/"b", root/"c"
            write(a, 0)
            write(b, 1)
            write(c, 2, "other")
            joined = combine([a, b], root/"joined")
            self.assertEqual([m["offset"] for m in joined.markers], [0, 4])
            items = list(joined.blocks(verify=True))
            np.testing.assert_array_equal(items[1]["seeds"], block()["seeds"]+1)
            self.assertEqual(joined.source["count"], 8)
            for other in (a, c):
                with self.assertRaises(ValueError):
                    combine([a, other], root/"invalid")

    def test_opening_control_never_sees_its_own_fixture_or_validation_labels(self):
        from dae.opening import controls, score
        index = dict(first=np.tile([0, 1], 10), train=np.arange(20) < 16,
                     seeds=np.repeat(np.arange(10), 2), winners=np.tile([0, 1], 10))
        decks = np.tile(["a", "b"], (20, 1))
        cards = np.arange(40).reshape(20, 2)
        cards[16, 0] = cards[0, 0]
        original = (index["seeds"] < 5) | (index["seeds"] == 8)

        def control():
            return controls(index, decks, cards, original, "ref")

        fixed = control()
        self.assertEqual(fixed.validation.sum(), 2)
        self.assertEqual(fixed.confirmation.sum(), 2)
        self.assertFalse(fixed.unseen_lists[16])
        self.assertTrue(fixed.unseen_lists[18])
        np.testing.assert_allclose(fixed.expected[:2], [[1, -1], [-1, 1]])
        index["winners"][16:] = 1-index["winners"][16:]
        np.testing.assert_array_equal(control().expected, fixed.expected)
        index["winners"][10:16] = 1-index["winners"][10:16]
        np.testing.assert_array_equal(control().common, fixed.common)
        before_flip = control()
        index["winners"][:2] = 1-index["winners"][:2]
        np.testing.assert_array_equal(control().expected[:2], before_flip.expected[:2])
        estimates = fixed.expected * .3
        outcomes = 1 - 2 * index["winners"][:, None] * np.ones((1, 2))
        outcomes[:, 1] *= -1
        report = score(estimates, outcomes, fixed.common, index["first"])
        self.assertAlmostEqual(report["delta"] + report["base"], np.square(outcomes-fixed.common-estimates).mean())
        index["train"][1] = False
        with self.assertRaises(ValueError):
            control()

    def test_export_diagnostics_skip_confirmation_and_require_complete_pairs(self):
        from dae.dataset import Archive, center, scalers
        from dae.fit import pack
        from dae.diagnostics import diagnose
        from optimizer import checksum
        from preference import head
        from score_dae import summarize
        b = block()
        b["train"][:] = False
        scale = scalers([dict(b, train=~b["train"])], 2)
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp)
            path = folder/"block-0.npz"
            np.savez(path, **b)
            cache = Archive(folder, dict(policy="policy", temperature=.5),
                            [dict(offset=0, seeds=[17, 32], digest=checksum(path))], "test")
            params = head.initialize(scale, 2, np.random.default_rng(29))
            head.export(folder/"model.json", params, scale, 2, "policy")
            calls = []
            report = diagnose(cache, folder/"model.json", {17}, lambda *v: calls.append(v))
            self.assertEqual([(seed, first) for seed, first, *_ in calls], [(17, 0), (17, 1)])
            self.assertEqual(report["total"]["decisions"], 5)
            with self.assertRaises(ValueError):
                diagnose(cache, folder/"model.json", {17, 99})
            baseline = np.tile([.2, -.2], (4, 1))
            y = pack(center(b, scale, .5), b, np.arange(4), scale, 2, baseline)[-1]
            np.testing.assert_allclose(y[0], [-1.2, 1.2])
            self.assertEqual(summarize(np.zeros_like(y), y, baseline, b["first"])["paired95"]["delta"], [0., 0.])

    def test_runtime_scoring_preserves_identical_candidates_and_first_tie(self):
        from preference import head
        from dae.dataset import scalers
        rng = np.random.default_rng(41)
        b = block()
        scale = scalers([b], 2)
        params = head.initialize(scale, 2, rng)
        params[1][:] = rng.normal(size=params[1].shape)
        params[2][:] = rng.normal(size=params[2].shape)
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp)/"head.json"
            head.export(path, params, scale, 2, "policy")
            score, _ = head.predictor(path, "policy", runtime=True)
            # JS accumulates each dot product into a Number before rounding the hidden layer.
            a, s = head.factors(scale, 2)
            x = head.transform(b["arms"][:1], scale[0])
            y = head.transform(b["shared"][:1], scale[1])
            actions = (x.astype(float) @ (params[0] * a[:, None])).astype(np.float32)
            gate = (y.astype(float) @ (params[1] * s) + params[2]).astype(np.float32)
            expected = .125
            for value, weight in zip(actions[0], gate[0], strict=True):
                expected += float(value) * float(weight)
            repeated = np.repeat(b["arms"][:1], 11, axis=0)
            result = score(np.full((1, 11), .125), repeated[None], b["shared"][:1])
            np.testing.assert_array_equal(result, np.full((1, 11), expected))
            self.assertEqual(result.argmax(), 0)

    def test_scaling_matches_full_training_input_and_excludes_validation(self):
        from dae.dataset import scalers
        from preference.head import scalers as full_scalers
        from types import SimpleNamespace
        b = block()
        scale = scalers([b], 2)
        lengths = b["lengths"]
        mass = np.repeat(1. / b["sizes"], b["sizes"])
        examples = [SimpleNamespace(mass=mass[i], shared=b["shared"][i],
                                    actions=b["arms"][sum(lengths[:i]):sum(lengths[:i+1])])
                    for i in range(5)]
        reference = full_scalers(examples, 2)
        b["shared"][5:] = 1e4
        b["arms"][sum(lengths[:5]):] = -1e4
        for other in (reference, scalers([b], 2)):
            for actual, expected in zip(scale, other, strict=True):
                np.testing.assert_allclose(actual, expected, atol=1e-6)

    def test_center_uses_behavior_probabilities_and_is_invariant_to_reordering(self):
        from dae.dataset import center, probabilities, scalers
        b = block()
        scale = scalers([b], 2)
        before = center(b, scale, .5)
        self.assertFalse(np.allclose(before, center(b, scale, 2.)))
        b["scores"][:2] += 10000
        b["scores"][:2] = b["scores"][:2][::-1]
        b["arms"][:2] = b["arms"][:2][::-1]
        b["selected"][0] = 1
        np.testing.assert_allclose(before, center(b, scale, .5), atol=1e-6)
        b["selected"][0] = 2
        with self.assertRaises(ValueError):
            center(b, scale, .5)
        with self.assertRaises(ValueError):
            probabilities(b["scores"], b["lengths"], 0.)

    def test_game_loss_and_gradients_match_uncompressed_all_actions(self):
        import torch
        from dae.dataset import center, probabilities, scalers
        from dae.fit import credit, loss, pack, upload
        from preference import head
        b = block()
        scale = scalers([b], 2)
        features = center(b, scale, .5)
        inputs = upload(pack(features, b, np.arange(4), scale, 2), "cpu")
        params = upload(head.initialize(scale, 2, np.random.default_rng(29)), "cpu")
        self.assertTrue(torch.equal(credit(params, inputs), torch.zeros(4, 2)))
        self.assertEqual(loss(params, inputs).item(), .75)
        params[1] += .2
        params[2] += .1
        for p in params:
            p.requires_grad_()
        starts, probs = probabilities(b["scores"], b["lengths"], .5)
        action_factor, state_factor = head.factors(scale, 2)
        expected = torch.zeros((4, 2))
        games = np.repeat(np.arange(4), b["sizes"])
        for row, (start, length) in enumerate(zip(starts, b["lengths"], strict=True)):
            span = slice(start, start+length)
            x = head.transform(b["arms"][span], scale[0]) * action_factor
            y = head.transform(b["shared"][row], scale[1]) * state_factor
            scores = head.forward(params, torch.tensor(x[None]), torch.tensor(y[None]))[0]
            selected = scores[b["selected"][row]]
            average = (scores * torch.tensor(probs[span], dtype=torch.float32)).sum()
            expected[games[row], b["owner"][row]] += selected - average
        goals = torch.tensor([[-1., 1.], [1., -1.], [0., 0.], [1., -1.]])
        self.assertTrue(torch.equal(inputs[-1], goals))
        torch.testing.assert_close(credit(params, inputs), expected)
        direct = ((expected - goals) ** 2).mean()
        compressed = loss(params, inputs)
        torch.testing.assert_close(compressed, direct)
        for a, c in zip(torch.autograd.grad(direct, params), torch.autograd.grad(compressed, params), strict=True):
            torch.testing.assert_close(a, c, atol=2e-6, rtol=1e-5)

    def test_seat_swap_and_padding_preserve_loss(self):
        from dae.dataset import center, scalers
        from dae.fit import loss, pack, upload
        from preference import head
        b = block()
        scale = scalers([b], 2)
        params = upload(head.initialize(scale, 2, np.random.default_rng(1)), "cpu")
        params[2] += .35

        def value(rows, indices):
            batch = pack(center(rows, scale, .5), rows, indices, scale, 2)

            return loss(params, upload(batch, "cpu")).item()

        original = value(b, np.arange(4))
        self.assertAlmostEqual(original, np.mean([value(b, [i]) for i in range(4)]), places=5)
        b["owner"] = 1 - b["owner"]
        b["first"] = 1 - b["first"]
        b["winners"] = np.where(b["winners"] < 0, -1, 1-b["winners"])
        self.assertAlmostEqual(original, value(b, np.arange(4)), places=5)

    def test_reject_cross_split_or_reused_seed_and_malformed_rewards(self):
        from dae.encode import validate_games
        rows = [dict(owner=o, terminal=True, reward=1-2*o, scores=[0, 0], selected=0) for o in range(2)]
        pair = [dict(split="train", decisions=deepcopy(rows),
                     match=dict(seed=7, deckIds=["a", "b"], startingPlayer=i, result=dict(winner=0))) for i in range(2)]
        seen = set()
        validate_games(pair, seen)
        with self.assertRaises(ValueError):
            validate_games(pair, seen)
        pair[1]["split"] = "validation"
        with self.assertRaises(ValueError):
            validate_games(pair, set())
        pair[0]["split"] = "validation"
        pair[1]["decisions"][0]["reward"] = -1
        with self.assertRaises(ValueError):
            validate_games(pair, set())

    def test_catalog_selection_rejects_validation_missing_duplicate_and_wrong_archive(self):
        from dae.dataset import SELECTION, training_indices
        from dae.encode import save_json
        b = block()
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp)/"selection.json"
            for seeds in ([], [32], [17, 32], [19], [17, 17]):
                save_json(path, dict(format=SELECTION, archive="a", seeds=seeds))
                with self.assertRaises(ValueError):
                    training_indices(b, "a", path)
            save_json(path, dict(format=SELECTION, archive="a", seeds=[17]))
            np.testing.assert_array_equal(training_indices(b, "a", path), [0, 1])
            with self.assertRaises(ValueError):
                training_indices(b, "b", path)
            b["first"][1] = 0
            with self.assertRaises(ValueError):
                training_indices(b, "a", path)

    def test_fit_and_export_and_cache_identity(self):
        from dae.dataset import archive, write_dataset, load_dataset
        from dae.encode import SOURCE, COMPLETE, VERSION, save_json
        from dae.fit import fit
        from optimizer import checksum
        from preference.head import predictor
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            b = block()
            path = root/"block-0.npz"
            np.savez(path, **b)
            save_json(root/SOURCE, dict(count=4, policy="policy", rawWidth=2, temperature=.5,
                                        catalog="catalog", version=VERSION))
            source = checksum(root/SOURCE)
            marker = dict(source=source, offset=0, seeds=[17, 32], count=4, decisions=9, digest=checksum(path))
            save_json(root/COMPLETE, dict(count=4, markers=[marker], source=source))
            cache = archive(root)
            write_dataset(cache, root/"data")
            report = fit(cache, root/"data", root/"output", "cpu", "CPU", batch_size=2, epochs=2)
            self.assertEqual(len(report["history"]), 3)
            self.assertEqual(report["train"]["decisions"], 5)
            self.assertEqual(report["validation"]["decisions"], 4)
            self.assertEqual(report["audit"]["games"], 2)
            self.assertEqual(report["audit"]["total"]["decisions"], 4)
            self.assertLess(report["audit"]["lossError"], 1e-4)
            selected = min(report["history"], key=lambda row: row["validation"]["loss"])
            self.assertEqual(report["model"], selected["model"])
            predict, _ = predictor(root/"output"/"epoch-0.json", "policy")
            before = b["scores"][:2][None]
            np.testing.assert_array_equal(before, predict(before, b["arms"][:2][None], b["shared"][:1]))
            with (root/"data"/"games.npz").open("ab") as stream:
                stream.write(b"changed")
            with self.assertRaises(ValueError):
                load_dataset(cache, root/"data")
