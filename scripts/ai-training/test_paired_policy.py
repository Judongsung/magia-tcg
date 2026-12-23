import contextlib
import hashlib
import importlib.util
import io
import json
from pathlib import Path
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch

import numpy as np

import directml_policy as gpu
import entity_encoder
from definition_encoder import OBJECT_VERSION
from network import ModelSpec, initialize
from pooling import MEAN, add_context
from train_policy import POLICY_VERSION, ranges, train_policy


class PairedPolicyTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        # PyTorch creates its device queues on the first backward pass, including CPU-only tests.
        if importlib.util.find_spec("torch_directml"):
            importlib.import_module("torch_directml")

    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.entities = self.root / "entities"
        self.entities.mkdir()
        self.meta = dict(dataset=temp.name, columns=["hp", "cost"], edgeTypes=["pair", "pair.reverse"],
                         observation=dict(version=1, columns=["health", "armor"]))
        self.data = SimpleNamespace(counts=np.array([2, 3, 2]))
        self.write_rules()
        manifest = dict(version=POLICY_VERSION, columns=["cost"], splits={})
        for n, split in enumerate(("train", "validation", "test")):
            manifest["splits"][split] = dict(games=1, decisions=3, candidates=7, missing=0)
            game = dict(seed=n, hash=str(n), labels=[[k, 1, 1, step, 0, list(range(k))]
                                                     for step, k in enumerate(self.data.counts.tolist())])
            (self.root / (split + ".jsonl")).write_text(json.dumps(game))
            np.array([1, 0, 1, 0, 2, 3, 0], np.int8).tofile(self.root / (split + ".bin"))
            with (self.entities / (split + ".jsonl")).open("w") as stream:
                for k in self.data.counts:
                    refs = [[0, -1, 2], [1, -1, 0, 2], [2, -1]]
                    row = dict(tokens=[[5, 0], [6, 1], [2, 2]], zones=[[0], [1], [2]], refs=refs[:k],
                               edges=[[0, 1, 0], [1, 0, 1]], definitions=[1, 1, 2], state=[[0, [0, 1]], [1, [1, 2]]])
                    print(json.dumps(row), file=stream)
        (self.root / "manifest.json").write_text(json.dumps(manifest))

    def write_rules(self, reverse=False):
        for literal in (False, True):
            records = [dict(kind="hero", id="hero", features=[[0, .6]]),
                       dict(kind="card", id="unit", features=[[1, 1]])]
            if literal and reverse:
                records.reverse()
            parts = [[[0, 1]], [[1, 1]]]
            columns = ["attack", "effect"]
            if literal:
                parts[1].append([2, 1])
                columns.append("id")
            raw = json.dumps(dict(version=OBJECT_VERSION, literalIds=literal, records=records,
                                  columns=columns, parts=parts)).encode()
            file = "literal.json" if literal else "definitions.json"
            (self.entities / file).write_bytes(raw)
            digest = hashlib.sha256(raw).hexdigest()
            if literal:
                self.meta["pairedDefinitions"] = dict(file=file, sha256=digest)
            else:
                self.meta.update(definitions=file, definitionHash=digest)
        (self.entities / "manifest.json").write_text(json.dumps(self.meta))

    def encoder(self):
        return entity_encoder.Encoder(self.entities, self.data, 32, 21, entity_encoder.ATTENTION, None)

    def test_disk_batch_is_lossless_after_shuffle_and_repeated_reads(self):
        rows = self.entities / "train.jsonl"
        entries = [json.loads(line) for line in rows.read_text().splitlines()]
        entries[1]["tokens"].append([.125, -2.5])
        entries[1]["definitions"].append(2)
        entries[1]["edges"] = []
        rows.write_text("".join(json.dumps(row) + "\n" for row in entries))
        memory = self.encoder()
        with tempfile.TemporaryFile() as stream:
            disk = entity_encoder.Encoder(self.entities, self.data, 32, 21, entity_encoder.ATTENTION, None,
                                          stream=stream)
            table = disk.tables[id(self.data)]
            self.assertIs(table, disk.literal_variant().tables[id(self.data)])
            np.testing.assert_array_equal(table.token_counts, [3, 4, 3])
            for ids in ([2, 0, 1, 0], [1], [0, 2, 1]):
                actual = disk.batch_items(self.data, ids)
                for row, ref in zip(actual, memory.batch_items(self.data, ids), strict=True):
                    for a, b in zip(row, ref, strict=True):
                        np.testing.assert_array_equal(a, b)
                np.testing.assert_array_equal(disk.project(self.data, ids)[0], memory.project(self.data, ids)[0])
            disk.release()
            self.assertFalse(disk.tables)

    def test_disk_validates_every_row_before_training(self):
        other = SimpleNamespace(counts=np.array([2, 3, 4]))
        with tempfile.TemporaryFile() as stream, self.assertRaisesRegex(ValueError, "Decision sizes"):
            entity_encoder.Encoder(self.entities, other, 32, 21, entity_encoder.ATTENTION, None, stream=stream)

    def test_disk_handles_empty_first_references_and_no_relation_schema(self):
        rows = [dict(tokens=[[1]], zones=[[], [], []], refs=[[-1, -1]]),
                dict(tokens=[[2]], zones=[[0], [], []], refs=[[0, -1]])]
        path = self.entities / "plain.jsonl"
        path.write_text("".join(json.dumps(row) + "\n" for row in rows))
        with tempfile.TemporaryFile() as stream:
            stream.write(b"prefix")
            table = entity_encoder.read_table(path, ["health"], stream=stream, counts=[1, 1])
            self.assertEqual(len(table), 2)
            self.assertEqual(table[0][1].shape, (0, 3))
            self.assertEqual(table[-1][1].shape, (2, 3))
            self.assertIsNone(table[-1][3])
            with self.assertRaises(IndexError):
                _ = table[2]

    def test_share_only_inputs_and_validate_both_catalogs(self):
        d = self.encoder()
        c = d.literal_variant()
        self.assertIs(c.tables, d.tables)
        for left, right in zip(c.params, d.params, strict=True):
            self.assertFalse(np.shares_memory(left, right))
        self.assertNotEqual(c.params[-1].shape, d.params[-1].shape)
        (self.entities / "literal.json").write_bytes((self.entities / "definitions.json").read_bytes())
        with self.assertRaisesRegex(ValueError, "literal definition"):
            d.literal_variant()
        self.write_rules(reverse=True)
        with self.assertRaisesRegex(ValueError, "indices"):
            self.encoder().literal_variant()

    def test_reject_unsupported_modes(self):
        with self.assertRaisesRegex(ValueError, "DirectML"):
            train_policy(self.root, paired=True)
        with self.assertRaisesRegex(ValueError, "microbatch"):
            train_policy(self.root, directml=True, micro_batch=0)

    @unittest.skipUnless(importlib.util.find_spec("torch"), "Optional PyTorch environment")
    def test_mixed_e12_keeps_simulator_losses_on_teacher_decisions_only(self):
        import torch
        torch.set_num_threads(1)
        human = SimpleNamespace(counts=self.data.counts.copy())
        (self.entities / "human.jsonl").write_bytes((self.entities / "train.jsonl").read_bytes())
        with tempfile.TemporaryFile() as stream:
            encoder = entity_encoder.Encoder(self.entities, self.data, 32, 21, entity_encoder.ATTENTION,
                                            human, stream=stream, e12=True)
            items = encoder.batch_items(self.data, [1, 0], (human, [0, 1, 2], .1))

        rng = np.random.default_rng(42)
        params = initialize(2, ModelSpec("policy", (32, 16), .001), rng)
        add_context(params, MEAN, 49)
        head = rng.normal(size=(16, 2)).astype(np.float32)
        sample = (np.array([0, 1]), np.array([2]), np.ones((2, 2), np.float32), np.array([True, False]))
        teacher = np.array([1, 0])
        source_weights = np.array([1.5, .5], np.float32)
        defeats = {1: ([0], [1, 2], True)}

        def forecast_loss(z, h, roles, variables, ids, weights, tensor, select):
            np.testing.assert_allclose(weights, np.array([.25, .75])[ids])
            # Contrast legal moves only. Padding varies with microbatch size.
            return ((z[:, 0] - z[:, 1]) @ variables[0]).sum()

        forecast = SimpleNamespace(state_width=0, params=[np.ones((16, 1), np.float32)], loss=forecast_loss)
        counts = np.array([3, 2, 2, 3, 2])
        x = rng.normal(size=(counts.sum(), 2)).astype(np.float32)

        def inputs(rows, sizes, weights):
            starts = ranges(sizes)
            return rows, sizes, starts, starts, None, np.array(weights, np.float32)

        def supervised(rows, data, micro_batch):
            return gpu.gradients("cpu", params, encoder, rows, data, sample, head, source_weights,
                                 forecast, teacher, defeats, micro_batch=micro_batch)

        data = inputs(x, counts, [.675, .225, .02, .03, .05])
        mixed = supervised(items, data, 1)
        # The conflicting teacher move is masked, but its defeat penalty keeps
        # the original weight even when its imitation weight is zero.
        base = supervised(items[:2], inputs(x[:5], counts[:2], [0., .225]), 4)
        extra = gpu.gradients("cpu", params, encoder, items[2:], inputs(x[5:], counts[2:], [.02, .03, .05]))
        for i, actual in enumerate(mixed):
            expected = base[i] + extra[i] if i < len(extra) else base[i]
            np.testing.assert_allclose(actual, expected, atol=2e-5, rtol=1e-3)
        with self.assertRaisesRegex(ValueError, "Teacher batch"):
            gpu.gradients("cpu", params, encoder, items, data, teacher_weights=source_weights, batch=teacher[:1])
        with self.assertRaisesRegex(ValueError, "teacher decision indices"):
            gpu.gradients("cpu", params, encoder, items, data, defeat_labels=defeats)

    @unittest.skipUnless(importlib.util.find_spec("torch_directml"), "Optional DirectML environment")
    def test_device_gradients_equal_separate_updates_with_auxiliary_and_defeat_mask(self):
        for e12 in (False, True):
            with self.subTest(e12=e12):
                self.compare_parallel(e12)

    def compare_parallel(self, e12):
        device, _ = gpu.open_device()
        d = entity_encoder.Encoder(self.entities, self.data, 32, 21, entity_encoder.ATTENTION, None, e12=e12)
        c = d.literal_variant()
        rng = np.random.default_rng(42)
        models = []
        for encoder in (d, c):
            params = initialize(2, ModelSpec("policy", (32, 16), .001), rng)
            add_context(params, MEAN, 49)
            models.append((params, encoder, rng.normal(size=(16, 2)).astype(np.float32), None))
        counts = self.data.counts
        starts = ranges(counts)
        ids = np.arange(len(counts))
        weights = np.ones(len(ids), np.float32)
        inputs = (rng.normal(size=(counts.sum(), 2)).astype(np.float32), counts, starts, starts,
                  None, weights / len(ids))
        sample = (np.array([0, 1, 5, 6]), np.array([2, 2]), rng.normal(size=(4, 2)).astype(np.float32),
                  np.array([True, False, True]))
        items = d.batch_items(self.data, ids)
        args = (items, inputs, sample, weights, ids, {1: ([0], [1, 2], True)}, 2)
        actual = gpu.model_gradients(device, models, *args)
        for model, gradients in zip(models, actual, strict=True):
            expected, = gpu.model_gradients(device, [model], *args)
            for a, b in zip(gradients, expected, strict=True):
                np.testing.assert_allclose(a, b, atol=2e-5, rtol=1e-3)
        empty = [(*item[:3], np.empty((0, 3), np.int32), *item[4:]) for item in items]
        for grads in gpu.model_gradients(device, models, empty, *args[1:]):
            np.testing.assert_array_equal(grads[len(params) + 6], 0)
        d.release_device()
        self.assertIsNone(d.definitions.gpu_parts)
        self.assertIsNotNone(c.definitions.gpu_matrix)
        c.heads += 1
        with self.assertRaisesRegex(ValueError, "Incompatible parallel"):
            gpu.model_gradients(device, models, *args)

    @unittest.skipUnless(importlib.util.find_spec("torch"), "Optional PyTorch environment")
    def test_bad_gradient_preserves_other_model_and_reports_failure(self):
        import torch
        real_gradients = gpu.model_gradients

        def bad_gradient(device, models, *args, **kwargs):
            if len(models) == 2:
                models[0][0][0][:] = np.nan
            return real_gradients(device, models, *args, **kwargs)

        with patch.object(gpu, "open_device", return_value=(torch.device("cpu"), "cpu")), \
                patch.object(gpu, "model_gradients", side_effect=bad_gradient), contextlib.redirect_stdout(io.StringIO()):
            with self.assertRaisesRegex(FloatingPointError, "D epoch 1"):
                train_policy(self.root, parent=self.root, method=MEAN, directml=True, paired=True,
                             entity_method=entity_encoder.ATTENTION, entity_folder=self.entities, epochs=2)
        pair, = self.root.glob("policy-*")
        failed = json.loads((pair / "D" / "report.json").read_text())
        self.assertIn("Non-finite", failed["error"])
        self.assertFalse((pair / "D" / "best.json").exists())
        self.assertTrue((pair / "C" / "best.json").exists())
        self.assertEqual(len(json.loads((pair / "C" / "report.json").read_text())["validation"]), 2)

    @unittest.skipUnless(importlib.util.find_spec("torch"), "Optional PyTorch environment")
    def test_independent_training_stop_and_export(self):
        import torch
        torch.set_num_threads(1)
        device = torch.device("cpu")
        kwargs = dict(parent=self.root, method=MEAN, seed=21, directml=True, entity_method=entity_encoder.ATTENTION,
                      entity_folder=self.entities, epochs=3, micro_batch=2, batch_size=3, adamw=.01, cosine=True)

        def evaluate(params, data, scaler, method, cards):
            losses = literal_loss if cards.definitions.table["literalIds"] else structural_loss

            return dict(loss=next(losses, 0.), agreement=0., correct=0, decisions=3)

        structural_loss = iter([1., 1.1])
        literal_loss = iter([1., .8, .7])
        with patch.object(gpu, "open_device", return_value=(device, "cpu")), patch("train_policy.PATIENCE", 1), \
                patch("train_policy.evaluate", side_effect=evaluate), contextlib.redirect_stdout(io.StringIO()):
            with patch.object(gpu, "pack", wraps=gpu.pack) as packed:
                pair = train_policy(self.root, paired=True, **kwargs)
                self.assertEqual(packed.call_count, 6)  # Two microbatches per epoch, shared by C and D.
            for name, epoch in (("D", 1), ("C", 3)):
                report = json.loads((pair / name / "report.json").read_text())
                self.assertEqual(report["bestEpoch"], epoch)
                self.assertEqual(report["variant"], name)
                self.assertEqual(len(report["validation"]), 2 if name == "D" else 3)
                if name == "C":
                    self.meta.update(definitions="literal.json", definitionHash=self.meta["pairedDefinitions"]["sha256"])
                    (self.entities / "manifest.json").write_text(json.dumps(self.meta))
                structural_loss = iter([1., 1.1])
                literal_loss = iter([1., .8, .7])
                solo = train_policy(self.root, **kwargs)
                paired = json.loads((pair / name / "best.json").read_text())
                single = json.loads((solo / "best.json").read_text())
                for a, b in zip(paired["layers"], single["layers"], strict=True):
                    np.testing.assert_allclose(a["weights"], b["weights"], atol=1e-5)
                a, b = [model["context"]["entities"] for model in (paired, single)]
                self.assertEqual(a["definitions"]["literalIds"], name == "C")
                for left, right in zip(a["matrices"], b["matrices"], strict=True):
                    np.testing.assert_allclose(left, right, atol=1e-5)
                for key in ("definitions", "relations", "observation"):
                    np.testing.assert_allclose(a[key]["weights"], b[key]["weights"], atol=1e-5)
