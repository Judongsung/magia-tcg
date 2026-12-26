"""Blind selection, paired outcomes and training separation for the DAE screen."""
from hashlib import sha256
from importlib.util import find_spec
from io import BytesIO
from itertools import product
import json
from pathlib import Path
import sys
import tarfile
import tempfile
import unittest
from unittest.mock import patch

import numpy as np

sys.path.insert(0, str(Path(__file__).parent / "reinforcement"))
from dae.screening import METHODS, quota_key, selections, verify_training
from preference.filters import PHASES
from screen_dae import ALTERNATIVE, CURRENT, INCONCLUSIVE, REVERSED, audit, classify, freeze, random_reference
from select_uniform import STARTS


def fixture():
    cells = product(range(2), PHASES, STARTS, range(4))
    return [dict(id=sha256(str(i).encode()).hexdigest(), seed=i+1, split="train", phase=phase,
                 arch=str(family), strategy=str(family), start=start, gap=j, owner=1,
                 deltas=[j, -j, -j, -j] if j != 1 else [1, 1, 1, 1], draws=list(range(4)),
                 original=2, alternative=5, pick=2)
            for i, (family, phase, start, j) in enumerate(cells)]


def label(row, deltas):
    def sample(i, delta):
        a = dict(idx=2, result=dict(winner=0 if delta >= 0 else 1))
        b = dict(idx=5, result=dict(winner=1 if delta > 0 else 0))

        return dict(seed=i, delta=delta, lines=[a, b])

    return dict(id=row["id"], key="archive", samples=[sample(i, d) for i, d in enumerate(deltas)])


class ScreenTests(unittest.TestCase):
    def test_orientation_repeat_and_adaptive_stop(self):
        row = fixture()[0]
        positive = label(row, [1, 0, 0, 1])
        self.assertEqual(classify(row, positive)["status"], ALTERNATIVE)
        self.assertEqual(classify(dict(row, pick=5), positive)["status"], CURRENT)
        self.assertEqual(classify(row, label(row, [0, 1, -1, 0]))["status"], REVERSED)
        for changes in ([0, 0], [0, 1, 0, 0], [1, -1, 1, 1]):
            self.assertEqual(classify(row, label(row, changes))["status"], INCONCLUSIVE)
        for changes in ([1, 0], [0, 0, 1, 1], [1, -1]):
            with self.assertRaises(ValueError):
                classify(row, label(row, changes))

    def test_bad_seed_action_delta_and_out_of_pair_rejected(self):
        row = fixture()[0]
        result = label(row, [1, 0, 0, 1])
        for patch in (dict(pick=0), dict(draws=[0, 1, 2, 2]), dict(draws=[0, 0, 1, 2, 3]),
                      dict(original=5, alternative=2)):
            with self.assertRaises(ValueError):
                classify(dict(row, **patch), result)
        result["samples"][0]["delta"] = -1
        with self.assertRaisesRegex(ValueError, "recomputed"):
            classify(row, result)

    def test_random_reference_is_without_replacement(self):
        rows = fixture()[:4]
        outcomes = {r["id"]: dict(status=ALTERNATIVE if i < 2 else CURRENT) for i, r in enumerate(rows)}
        ref = random_reference(rows, outcomes, {quota_key(rows[0]): 2})
        np.testing.assert_allclose(ref["mass"], [1/6, 4/6, 1/6])
        self.assertAlmostEqual(ref["expected"], 1)

    def test_multiple_cells_convolve_independently(self):
        rows = fixture()[:8]
        outcomes = {r["id"]: dict(status=ALTERNATIVE if i % 2 else CURRENT) for i, r in enumerate(rows)}
        ref = random_reference(rows, outcomes, {quota_key(r): 1 for r in rows})
        np.testing.assert_allclose(ref["mass"], [.25, .5, .25])
        self.assertEqual(ref["interval"], [0, 2])
        self.assertAlmostEqual(sum(ref["mass"][1:]), .75)

    @unittest.skipUnless(find_spec("scipy"), "requires SciPy")
    def test_equal_quotas_and_label_blind_tie_breaks(self):
        rows = fixture()
        picked, quotas = selections(rows, 12)
        self.assertEqual((picked, quotas), selections([dict(r, vote=1) for r in reversed(rows)], 12))
        self.assertEqual(set(picked), set(METHODS))
        by_id = {r["id"]: r for r in rows}
        for name, ids in picked.items():
            self.assertEqual(len(ids), 12)
            self.assertEqual(len(set(quota_key(by_id[i]) for i in ids)), 12)
            if name != "random":
                self.assertEqual({by_id[i]["gap"] for i in ids}, {dict(gap=0, dae=3, ensemble=1)[name]})

    @unittest.skipUnless(find_spec("scipy"), "requires SciPy")
    def test_rounded_quotas_are_checked_without_rerunning_solver(self):
        rows = fixture()
        picks, quotas = selections(rows, 15)
        self.assertEqual(sorted(quotas.values()), [1]*9 + [2]*3)
        fixed = [[*key, n] for key, n in quotas.items()]
        with patch("dae.screening.select", side_effect=AssertionError):
            self.assertEqual(selections(rows, 15, fixed=fixed), (picks, quotas))
            with self.assertRaisesRegex(ValueError, "quota"):
                selections(rows, 15, fixed=[[*key, 1 + int(i == 0)*3] for i, key in enumerate(quotas)])

    @unittest.skipUnless(find_spec("scipy"), "requires SciPy")
    def test_ensemble_breaks_equal_votes_by_mean_rank(self):
        rows = fixture()
        for i, row in enumerate(rows):
            row["deltas"] = [10, 1, 1, 1] if i % 4 == 0 else [1, 2, 2, 2]
        picks, _ = selections(rows, 12)
        self.assertTrue(set(picks["ensemble"]).isdisjoint(picks["dae"]))

    @unittest.skipUnless(find_spec("scipy"), "requires SciPy")
    def test_frozen_plan_precedes_labels_and_rejects_corruption(self):
        rows = fixture()
        heads = {name: dict(archive="ref", digest=name, games=1) for name in "ABCD"}
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            source, plan = root / "scores.json", root / "plan.json"
            inputs = root / "inputs"
            inputs.mkdir()
            index = inputs / "games.npz"
            np.savez(index, train=[True, False], seeds=[99, 100])
            meta = dict(archive="ref", index=sha256(index.read_bytes()).hexdigest())
            (inputs / "manifest.json").write_text(json.dumps(meta))
            for seed in (99, 100):
                with self.assertRaisesRegex(ValueError, "overlap"):
                    verify_training([dict(seed=seed)], heads, [inputs])
            manifest = json.dumps(dict(models={"base": "hash"}, follow="base")).encode()
            (root / "manifest.json").write_bytes(manifest)
            script = b"rollout"
            with tarfile.open(root / "methods.tar.gz", "w:gz") as archive:
                member = tarfile.TarInfo("archive/paired.mjs")
                member.size = len(script)
                archive.addfile(member, BytesIO(script))
            identity = sha256(manifest + script).hexdigest()
            source.write_text(json.dumps(dict(rows=rows, heads=heads, excluded=[], policy="hash",
                                              manifest=sha256(manifest).hexdigest())))
            locked = freeze(source, [inputs], 12)
            plan.write_text(json.dumps(locked))
            files = {}
            for r in rows:
                path = root / (r["id"] + ".json")
                path.write_text(json.dumps(dict(label(r, [0, 0]), key=identity)))
                files[path.name] = sha256(path.read_bytes()).hexdigest()
            complete = root / "complete.json"
            complete.write_text(json.dumps(dict(key="wrong", files=files)))
            with self.assertRaisesRegex(ValueError, "rollout archive"):
                audit(source, plan, root, root)
            complete.write_text(json.dumps(dict(key=identity, files=files)))
            self.assertEqual(audit(source, plan, root, root)["pool"]["pairs"], 96)
            path.write_text("{}")
            with self.assertRaisesRegex(ValueError, "Checksum"):
                audit(source, plan, root, root)
            locked["methods"]["gap"].pop()
            plan.write_text(json.dumps(locked))
            with self.assertRaisesRegex(ValueError, "frozen"):
                audit(source, plan, root, root)
