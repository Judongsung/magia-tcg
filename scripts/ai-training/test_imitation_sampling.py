import contextlib
from hashlib import sha256
import io
import json
from pathlib import Path
import tempfile
import unittest

import numpy as np

from imitation_sampling import balance, load_plan, PLAN, quotas, write_plan
from samples import SPLITS
from train_policy import POLICY_VERSION, train_policy


class ImitationSamplingTests(unittest.TestCase):
    def test_remainders_balance_both_axes_and_each_cell(self):
        for size in range(48, 96):
            counts = quotas(size, 16, np.random.default_rng(1)).reshape(16, 3)
            self.assertEqual(counts.sum(), size)
            for group in (counts, counts.sum(0), counts.sum(1)):
                self.assertLessEqual(np.ptp(group), 1)

    def test_unchanged_rows_and_resampling_have_the_same_loss_mass(self):
        cells = np.repeat(np.arange(6), [1, 2, 4, 6, 9, 11])
        weights = np.linspace(.25, 1.75, len(cells))
        order, weighted, sampled = balance(cells, 2, weights)
        np.testing.assert_array_equal(order, balance(cells, 2, weights)[0])
        self.assertLessEqual(np.ptp(np.bincount(cells[order])), 1)
        for selected, mass in ((np.arange(len(cells)), weighted), (order, sampled)):
            totals = np.bincount(cells[selected], weights=mass[selected])
            np.testing.assert_allclose(totals, len(cells) / 6, rtol=1e-6)
            for group in range(6):
                ids = np.flatnonzero(cells == group)
                self.assertLessEqual(np.ptp(np.bincount(selected, minlength=len(cells))[ids]), 1)
                np.testing.assert_allclose(mass[ids] / weights[ids], mass[ids[0]] / weights[ids[0]], rtol=1e-6)
        with self.assertRaisesRegex(ValueError, "Missing"):
            balance(cells[1:], 2, weights[1:])

    def test_full_policy_fit_uses_only_the_training_plan_and_keeps_normalization(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            meta = dict(version=POLICY_VERSION, columns=["a"], limit=48, splits={})
            hashes = {}
            for seed, split in enumerate(SPLITS, 1):
                records = []
                for start in (0, 1):
                    labels = [[2, int(i == 0), turn, i + 1, 0, [0, 1]]
                              for i, turn in enumerate([1, 5, 11, 13, 15, 17])]
                    records.append(dict(hash=f"{split}-{start}", seed=seed, labels=labels))
                encoded = "".join(json.dumps(r) + "\n" for r in records).encode()
                binary = np.arange(24, dtype=np.int8).tobytes()
                (root / (split + ".jsonl")).write_bytes(encoded)
                (root / (split + ".bin")).write_bytes(binary)
                meta["splits"][split] = dict(games=2, decisions=12, candidates=24, missing=0)
                hashes[split] = dict(labels=sha256(encoded).hexdigest(), candidates=sha256(binary).hexdigest())
            (root / "manifest.json").write_text(json.dumps(meta))
            source, plan = root / "inventory", root / "plan"
            source.mkdir()
            spec = dict(catalog="fixture", games=2, decisions=12, candidates=24, hashes=hashes["train"])
            (source / "manifest.json").write_text(json.dumps(spec))
            with (source / "decisions.jsonl").open("w", encoding="utf8") as output:
                for start in (0, 1):
                    rows = [dict(owner=0, phase=phase, step=i + 1, cnt=2, choice=int(i == 0))
                            for i, phase in enumerate(["early", "middle", "late", "late", "late", "late"])]
                    game = dict(seed=1, hash=f"train-{start}", starter=start, decisions=rows,
                                seats=[dict(strategy="demo", arch="demo")])
                    output.write(json.dumps(game) + "\n")
            saved = write_plan(source, plan)
            self.assertEqual(saved["sampled"]["phaseCounts"], [4, 4, 4])
            self.assertEqual(saved["weighted"]["phaseCounts"], [2, 2, 8])

            def fit(**options):
                with contextlib.redirect_stdout(io.StringIO()):
                    dest = train_policy(root, root, epochs=1, **options)

                return json.loads((dest / "best.json").read_bytes()), json.loads((dest / "report.json").read_bytes())

            baseline, original = fit()
            for mode in ("sampled", "weighted"):
                trained, report = fit(imitation_plan=plan, imitation_mode=None if mode == "sampled" else mode)
                self.assertEqual(report["imitation"]["mode"], mode)
                self.assertEqual(original["dataHashes"], report["dataHashes"])
                self.assertEqual(baseline["mean"], trained["mean"])
                self.assertEqual(baseline["inverseStd"], trained["inverseStd"])
                self.assertNotEqual(baseline["layers"], trained["layers"])
            with self.assertRaisesRegex(ValueError, "another split"):
                load_plan(plan, hashes["test"], np.ones(12))
            (plan / PLAN).write_bytes(b"changed")
            with self.assertRaisesRegex(ValueError, "checksum"):
                load_plan(plan, hashes["train"], np.ones(12))
