"""Small, synthetic E16 store checks. Never require a private policy or replay."""
import importlib.util
from contextlib import nullcontext
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

import numpy as np


@unittest.skipUnless(sys.platform.startswith("linux") and importlib.util.find_spec("torch"), "Linux CPU PyTorch")
class StoreTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        path = str(Path(__file__).parent / "reinforcement" / "e16")
        sys.path.insert(0, path)
        cls.addClassCleanup(sys.path.remove, path)

    def setUp(self):
        from store import VERSION, rules, signature
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.contract = dict(version=VERSION, policy="frozen", catalog="cards", rules=rules())
        self.games = [dict(seed=seed, starter=i, split=split, decisions=1, hash=signature([seed, i]),
                           identity=signature([seed, i, "layout"]), labels=[[3, i+2, 0]], comparisons={})
                      for seed, split in ((1, "train"), (2, "train"), (8, "validation"), (9, "test")) for i in (0, 1)]

    def view(self):
        from store import canonical, feature_key, labels, signature, write_pair
        files = []
        for i in range(0, len(self.games), 2):
            pair = self.games[i:i+2]
            arrays = dict(labels=labels(pair), orders=np.array([b"a", b"b"]),
                          regions=np.full((2, 704), i), context=np.zeros((2, 64)),
                          scores=np.arange(5) + 10*i, actions=np.full((5, 64), i))
            files.append(write_pair(self.root, feature_key(self.contract, pair), pair, arrays).name)
        data = dict(games=self.games, files=files, contract=self.contract)
        path = self.root / "test.json"
        path.write_bytes(canonical(dict(data, checksum=signature(data))))
        return path

    def test_split_and_order(self):
        from store import select, validate
        validate(self.games)
        self.assertEqual(select(self.games, [4, 2, 2], [2, 1]), [2, 0, 4, 6])
        for seeds in ([1, 1], [8], [9]):
            with self.assertRaises(ValueError):
                select(self.games, [2, 0, 0], seeds)
        with self.assertRaises(ValueError):
            validate(self.games + self.games[:2])
        self.games[-1]["split"] = "train"
        with self.assertRaises(ValueError):
            validate(self.games)

    def test_head_and_target_independent_identity(self):
        from store import HERE, encoder_source, feature_key
        code = (HERE / "model.py").read_text()
        head = code.replace("BRANCH = 256", "BRANCH = 128").replace("SEED = 62031", "SEED = 345")
        self.assertEqual(encoder_source(code), encoder_source(head.replace("self.mid", "self.hidden")))
        self.assertNotEqual(encoder_source(code), encoder_source(code.replace("n > 1", "n > 2")))
        pair = self.games[:2]
        key = feature_key(self.contract, pair)
        pair[0]["labels"][0][-1] = 1
        self.assertEqual(key, feature_key(self.contract, pair))
        for field in ("rules", "policy", "catalog"):
            self.assertNotEqual(key, feature_key(self.contract | {field: "changed"}, pair))
        pair[0]["identity"] = "changed order or deck"
        self.assertNotEqual(key, feature_key(self.contract, pair))

    def test_changed_source_rejected_before_training(self):
        from store import confirm, read_view
        for game in self.games:
            game["source"] = game["hash"]
        record = read_view(self.view())
        for field in ("identity", "source"):
            changed = [self.games[0] | {field: "changed"}, *self.games[1:]]
            with patch("store.source", return_value=nullcontext((self.contract, changed, None))):
                with self.assertRaisesRegex(ValueError, "Stale game"):
                    confirm(record, self.root, None)
        policy = self.contract | {"policy": "changed"}
        with patch("store.source", return_value=nullcontext((policy, self.games, None))):
            with self.assertRaisesRegex(ValueError, "Stale encoder"):
                confirm(record, self.root, None)

    def test_integrity_and_restore(self):
        from archive import pack, unpack, sha256
        from fit import MappedDataset, torch
        from store import read_view
        path = self.view()
        out = self.root / "cache.tar.gz"
        pack(path, out)
        target = self.root / "empty"
        with self.assertRaises(ValueError):
            unpack(out, target, "wrong")
        unpack(out, target, sha256(out))
        restored = target / "view.json"
        record = read_view(restored)
        self.assertEqual(read_view(path), record)
        dataset = MappedDataset(restored, record, "train")
        features, pad = dataset.batch(torch.tensor([3, 0, 1]))
        self.assertEqual(features[3].tolist(), [22, 23, 24, 0, 1, 2, 3, 4])
        self.assertEqual(pad(features[3]).argmax(1).tolist(), [2, 1, 2])
        self.assertEqual(dataset.size, 4)
        with patch("store.rules", return_value="changed"):
            with self.assertRaises(ValueError):
                read_view(restored)
        (target / record["files"][0]).write_bytes(b"damaged")
        with self.assertRaises(ValueError):
            read_view(restored)

