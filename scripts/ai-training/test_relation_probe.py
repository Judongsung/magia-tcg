import unittest

import numpy as np

from relation_probe import collisions, fit, probe, SOURCE, TARGET


class RelationProbeTest(unittest.TestCase):
    def test_conflicts_require_opposite_labels_for_same_kind(self):
        rows = [dict(kind="search", pair=1, label=True), dict(kind="aura", pair=1, label=False),
                dict(kind="aura", pair=2, label=True)]
        self.assertEqual(collisions(rows, "pair"), [])
        rows.append(dict(kind="search", pair=1, label=False))
        self.assertEqual(len(collisions(rows, "pair")), 1)

    def test_grouped_gradient_matches_interleaved_sources(self):
        rng = np.random.default_rng(42)
        left = rng.normal(size=(3, 4)).repeat([2, 5, 3], axis=0)
        right = rng.normal(size=(10, 3))
        labels = rng.integers(0, 2, size=10)
        weights = rng.random(10)
        order = rng.permutation(10)
        expected = fit(left, right, labels, weights)
        shuffled = fit(left[order], right[order], labels[order], weights[order])
        np.testing.assert_allclose(expected, shuffled, atol=1e-9)

    def test_held_out_rule_has_no_example_of_its_unique_filter(self):
        rows = [dict(source=str(s), target=str(t), kind="aura", zone="board", pair=t % 2,
                     label=bool(t % 2), filtered=True) for s in range(5) for t in range(10, 50)]
        data = dict(rows=rows, attributes={str(t): [t % 2] for t in range(10, 50)},
                    filters={str(s): [int(s == 0), int(s != 0)] for s in range(5)},
                    pairs=[[[1], [0]], [[1], [1]]])
        source = probe(data, 42, SOURCE)
        self.assertFalse(source["0/aura/board"]["seenFilter"])
        self.assertTrue(source["1/aura/board"]["seenFilter"])
        target = probe(data, 42, TARGET)
        self.assertEqual(target["0/aura/board"]["base"], 1)
