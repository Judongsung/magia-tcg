import importlib.util
import json
import sys
import tempfile
import unittest
from collections import Counter
from hashlib import sha256
from itertools import product
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent / "reinforcement"))

from preference.positions import INDEX, MANIFEST, POSITION_FORMAT, POSITIONS, STATIC_FILES, inventory, materialize
from select_uniform import BOARDS, PHASES, STARTS, prepare, select


def samples(families=4, copies=1):
    source = product(range(families), PHASES, STARTS, BOARDS, range(copies))

    return [dict(id=str(i), seed=i + 1, split="train", arch=f"deck-{deck}", phase=phase,
                 start=start, board=board) for i, (deck, phase, start, board, _) in enumerate(source)]


@unittest.skipIf(importlib.util.find_spec("scipy") is None, "requires SciPy for uniform selection")
class UniformTest(unittest.TestCase):
    def test_equal_cross_product_and_marginals_with_rounding(self):
        rows = samples(16, 3)
        # The surplus belongs to a single deck in the late game.
        rows.extend(dict(row, id="extra-" + row["id"], seed=row["seed"] + 2000)
                    for row in rows[:100] if row["arch"] == "deck-0" and row["phase"] == "late")
        picked = select(rows)
        self.assertEqual(len(picked), 600)
        self.assertEqual(len({r["seed"] for r in picked}), 600)
        self.assertEqual(Counter(r["phase"] for r in picked), dict.fromkeys(PHASES, 200))
        self.assertEqual(Counter((r["start"], r["board"]) for r in picked),
                         dict.fromkeys(product(STARTS, BOARDS), 100))
        by_deck = Counter(r["arch"] for r in picked)
        joint = Counter((r["arch"], r["phase"]) for r in picked)
        self.assertEqual((len(by_deck), set(by_deck.values())), (16, {37, 38}))
        self.assertEqual((len(joint), set(joint.values())), (48, {12, 13}))

    def test_controls_are_reusable_but_not_outcomes_or_repeated_seeds(self):
        rows = samples(2)
        rows[0]["seed"] = rows[1]["seed"]
        previous = {r["id"] for r in rows[:18:2] + rows[19::2]}
        a = select(rows, 18, previous)
        b = select([dict(r, winner=0, vote=1) for r in reversed(rows)], 18, previous)
        self.assertEqual([r["id"] for r in a], [r["id"] for r in b])
        self.assertEqual(len({r["seed"] for r in a}), 18)
        self.assertEqual({r["id"] for r in a}, previous)

    def test_reject_missing_cell_duplicate_id_and_held_out_data(self):
        rows = samples(2)
        with self.assertRaisesRegex(ValueError, "deck-0.*early"):
            select(rows[6:], 18)
        with self.assertRaisesRegex(ValueError, "Duplicate"):
            select(rows + rows[:1], 18)
        with self.assertRaisesRegex(ValueError, "Invalid training"):
            select([dict(rows[0], split="test"), *rows[1:]], 18)
        with self.assertRaisesRegex(ValueError, "Insufficient joint coverage"):
            select([dict(r, seed=i % 9) for i, r in enumerate(rows)], 18)


class PositionArchiveTest(unittest.TestCase):
    def test_group_variants_and_reject_ambiguous_tags(self):
        old = dict(tags=["attack", "early"], strategy="npc-alt", turn=2, id="one")
        grouped, = prepare([old], {"npc-alt": "same"}, archive=True)
        self.assertEqual((grouped["arch"], grouped["phase"], grouped["start"]), ("same", "early", "second"))
        with self.assertRaisesRegex(ValueError, "Ambiguous"):
            list(prepare([dict(old, tags=["middle", "late"])], {}, archive=True))
        with self.assertRaisesRegex(ValueError, "truncated"):
            list(prepare([dict(old, primary=True, atLimit=True)], {}))

    def test_subset_retains_the_source_and_recomputes_game_weights(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            dest = root / "selected"
            rows = [dict(seed=2, step=i, matchId=1, split="train", owner=1, turn=4, id=str(i),
                         slot="early", weight=.5, reasons=["early"]) for i in (2, 3)]
            encoded = b"".join(json.dumps(r).encode() + b"\n" for r in rows)
            files = {}
            for name in [INDEX, POSITIONS, *STATIC_FILES]:
                data = encoded if name in (INDEX, POSITIONS) else b"{}"
                (root / name).write_bytes(data)
                files[name] = sha256(data).hexdigest()
            meta = dict(format=POSITION_FORMAT, files=files, count=2, totals=dict(matches=1))
            (root / MANIFEST).write_text(json.dumps(meta))
            original, source, digest = inventory(root)
            materialize(root, dest, original, source, dict(ids=["3"], budget=1, source=digest))
            result, selected, _ = inventory(dest)
            self.assertEqual(selected, [dict(rows[1], weight=1)])
            self.assertEqual(result["count"], 1)
            self.assertEqual(result["selection"]["source"], digest)
            self.assertEqual(inventory(root)[1], rows)
            (root / INDEX).write_bytes(b"invalid")
            with self.assertRaisesRegex(ValueError, "Checksum"):
                inventory(root)
