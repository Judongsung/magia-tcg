import hashlib
import importlib.util
import json
from pathlib import Path
import tempfile
from types import SimpleNamespace
import unittest

import numpy as np

import auxiliary
import directml_policy
import entity_encoder
from network import ModelSpec, initialize
from pooling import MEAN, add_context, gradients, predict
from train_policy import grouped_loss, ranges


class DirectMLPolicyTest(unittest.TestCase):
    def test_pack_keeps_edges_and_labels_local_when_reordered(self):
        items = [(np.ones((2, 3)), np.array([[0, 1, 1]]), 3, np.array([[0, 1, 0], [0, 1, 0]])),
                 (np.ones((1, 3)), np.array([[1, 0, 1]]), 2, np.empty((0, 3), int))]
        packed = directml_policy.pack(items, 3, 2, np.ones((5, 4)), np.array([0, 3]), np.array([2, 3]),
                                      np.array([.2, .8]), np.array([1, 0]))
        _, invalid, refs, edges, _, mean, illegal, targets = packed
        self.assertLess(invalid[0, 0, 0, 1], 0)
        self.assertLess(illegal[0, 2], 0)
        self.assertEqual(edges[1, 0, 1, 0], 2)
        self.assertEqual(edges[0].sum(), 0)
        self.assertEqual(refs[1, 0, 1], 1)
        np.testing.assert_allclose(mean.sum(axis=1), 1)
        np.testing.assert_allclose(targets, [[.8, 0, 0], [0, 0, .2]])

    @unittest.skipUnless(importlib.util.find_spec("torch_directml"), "Optional DirectML environment")
    def test_device_gradients_match_numpy_with_edges_and_auxiliary(self):
        for rules, state in ((False, False), (True, False), (True, True)):
            with self.subTest(definitions=rules, state=state):
                self.compare_gradients(rules, state)
        with self.subTest(objects=True):
            self.compare_gradients(True, True, objects=True)

    def compare_gradients(self, rules, state, objects=False):
        device, _ = directml_policy.open_device()
        rng = np.random.default_rng(77)
        counts = rng.integers(2, 5, size=directml_policy.MICRO_BATCH + 1)
        starts = ranges(counts)
        data = SimpleNamespace(counts=counts)
        weights = np.ones(len(counts), np.float32)
        x = rng.normal(size=(counts.sum(), 6)).astype(np.float32)
        params = initialize(x.shape[1], ModelSpec("policy", (64, 32), .001), rng)
        add_context(params, MEAN, 78)
        head = rng.normal(scale=.05, size=(32, 3)).astype(np.float32)
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            meta = dict(columns=["hp", "attack", "enemyPile"], edgeTypes=["ready", "ready.reverse"])
            if rules:
                records = [dict(kind="hero", id="a", features=[[0, 1]]),
                           dict(kind="card", id="b", features=[[1, .75]])]
                table = dict(version=1, columns=["a", "b"], records=records)
                if objects:
                    table.update(version=2, parts=[[[0, 1], [1, .5]], [[1, 2]], [[0, .2]]])
                    records[1]["features"].append([2, .5])
                raw = json.dumps(table).encode()
                (root / "definitions.json").write_bytes(raw)
                meta.update(definitions="definitions.json", definitionHash=hashlib.sha256(raw).hexdigest())
            if state:
                meta["observation"] = dict(version=1, columns=["attack", "unused", "poison"])
            (root / "manifest.json").write_text(json.dumps(meta))
            with (root / "train.jsonl").open("w") as output:
                for count in counts:
                    row = dict(tokens=rng.normal(size=(count + 1, 3)).tolist(), zones=[[0], [1], [], [], [], [], []],
                               refs=[[i, -1, i + 1] for i in range(count)], edges=[[1, 0, 1], [0, 1, 0]])
                    if rules:
                        row["definitions"] = [1, 1, 2] + [0] * (count - 2)
                    if objects:
                        row["refs"][0].append(0)
                    if state:
                        row["state"] = [[0, [0, 1, 2, 2]], [1, [0, -3]]]
                    print(json.dumps(row), file=output)
            encoder = entity_encoder.Encoder(root, data, 64, 77, entity_encoder.ATTENTION, None, width=64)
        encoder.params[-1][:] = .1
        if state:
            encoder.params[-2][:] = .03
        ids = np.arange(len(counts))
        offsets, backward = encoder.project(data, ids)
        cache, logits = predict(params, x, counts, starts, None, MEAN, offsets)
        valid = ids % 2 == 0
        sample = ((starts[valid, None] + [0, 1]).ravel(), np.full(valid.sum(), 2),
                  rng.normal(size=(2 * valid.sum(), head.shape[1])).astype(np.float32), valid)
        _, upstream, dw = auxiliary.auxiliary_loss(cache[2], head, sample, weights)
        _, delta = grouped_loss(logits, counts, starts, starts)
        dh = np.empty_like(offsets)
        expected = gradients(params, cache, delta[:, None] / len(ids), MEAN, decay=0,
                             hidden_delta=auxiliary.WEIGHT * upstream, offset_gradient=dh)
        expected.extend([*backward(dh), auxiliary.WEIGHT * dw])
        inputs = (x, counts, starts, starts, None, weights / len(ids))
        actual = directml_policy.gradients(device, params, encoder, encoder.batch_items(data, ids), inputs,
                                          sample, head, weights)
        if rules:
            self.assertGreater(np.linalg.norm(actual[-2]), 0)
        if state:
            self.assertGreater(np.linalg.norm(actual[-3]), 0)
            np.testing.assert_array_equal(actual[-3][1], 0)
        for gpu, cpu in zip(actual, expected, strict=True):
            np.testing.assert_allclose(gpu, cpu, atol=2e-5, rtol=1e-3)
