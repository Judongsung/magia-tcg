import unittest
from itertools import product
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).parent / "reinforcement"))

from preference.league_weights import POINTS, Preference, preference, weights


class LeagueTest(unittest.TestCase):
    def test_full_grid(self):
        for initial, x, y in product((-1, -.5, .5, 1), POINTS, POINTS):
            votes = [1 if v > 0 else -1 for v in (x, y) if v]
            direction = votes[0] if votes and len(set(votes)) == 1 else 0
            weight = len(votes) / 2 if direction else 0
            aligned = [v if initial > 0 else -v for v in (x, y)]
            for rule in ("A", "B"):
                expected = 0 if rule == "B" and weight == .5 and direction * initial < 0 else weight
                actual = preference(initial, [x, y], rule, aligned=aligned)
                self.assertEqual(actual, Preference(direction, expected))

    def test_density_uses_all_rows_in_both_arms(self):
        rows = [dict(initial=0, repeats=[]), dict(initial=-1, repeats=[1, 0]),
                dict(initial=-1, repeats=[1, 1])]
        a, da = weights(rows, "A")
        b, db = weights(rows, "B")
        self.assertEqual((da, db), (.5, .5))
        self.assertEqual([x.weight for x in a], [0, .5, 1])
        self.assertEqual([x.weight for x in b], [0, 0, 1])

    def test_reject_invalid_rows(self):
        for args in [(0, [1, 0], "A"), (1, [], "B"), (-1, [2, 0], "A"), (1, [1, 0], "C")]:
            with self.assertRaises(ValueError):
                preference(*args)
        with self.assertRaises(ValueError):
            preference(-1, [0, 1], "B", aligned=[0, 1])
        with self.assertRaises(ValueError):
            weights([dict(initial=0, repeats=[])], "A")


if __name__ == "__main__":
    unittest.main()
