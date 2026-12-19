"""Measure policy input ambiguity and probe source/subject pairs without retraining a policy."""
from collections import defaultdict
import json
from pathlib import Path
import sys

import numpy as np

SEEDS = (62031, 62032, 62033)
FOLDS = 5
STEPS = 120
RATE = 0.03
MIN_CLASS = 4
BASE, SHUFFLED, TAGS, BOTH = "base", "shuffled", "tags", "both"
TARGET, SOURCE = "target", "source"


def grouped(rows, keys):
    groups = defaultdict(list)
    for i, row in enumerate(rows):
        groups[tuple(row[k] for k in keys)].append(i)
    return groups


def collisions(rows, field):
    # Compare only the same relationship question. The kind is not a model input.
    conflicts = []
    for indices in grouped(rows, ("kind", field)).values():
        yes = [rows[i] for i in indices if rows[i]["label"]]
        no = [rows[i] for i in indices if not rows[i]["label"]]
        if yes and no:
            conflicts.append(dict(positive=yes, negative=no))
    return conflicts


def fit(left, right, labels, weights):
    # Bilinear logistic readout with a bias on each side, no IDs or rule metadata.
    starts = np.r_[0, np.flatnonzero((left[1:] != left[:-1]).any(axis=1)) + 1]
    left = left[starts]
    sizes = np.diff(np.r_[starts, len(right)])
    w = np.zeros((left.shape[1], right.shape[1]))
    m, v = 0, 0
    for step in range(1, STEPS + 1):
        logits = np.einsum("ij,ij->i", np.repeat(left @ w, sizes, axis=0), right)
        errors = (1 / (1 + np.exp(-np.clip(logits, -40, 40))) - labels) * weights
        grad = left.T @ np.add.reduceat(errors[:, None] * right, starts, axis=0)
        m = 0.9 * m + 0.1 * grad
        v = 0.999 * v + 0.001 * grad**2
        w -= RATE * (m / (1 - 0.9**step)) / (np.sqrt(v / (1 - 0.999**step)) + 1e-8)
    return w


def probe(data, seed, role):
    rows = data["rows"]
    labels = np.array([int(row["label"]) for row in rows])
    left, right = np.asarray(data["pairs"])[[row["pair"] for row in rows]].transpose(1, 0, 2)
    left = np.column_stack((left, np.ones(len(rows))))
    right = np.column_stack((right, np.ones(len(rows))))
    ids, targets = np.unique([row[TARGET] for row in rows], return_inverse=True)
    sources, origins = np.unique([row[SOURCE] for row in rows], return_inverse=True)
    tags = np.array([data["attributes"][card] for card in ids])
    rng = np.random.default_rng(seed)
    filters = np.array([data["filters"][card] for card in sources])
    held, indices = (ids, targets) if role == TARGET else (sources, origins)
    assignment = rng.permutation(len(held)) % FOLDS
    folds = assignment[indices]
    tagged = np.column_stack((right, tags[targets]))
    variants = {BASE: (left, right), SHUFFLED: (left, np.column_stack((right, rng.permutation(tags)[targets]))),
                TAGS: (left, tagged), BOTH: (np.column_stack((left, filters[origins])), tagged)}
    groups = {}
    for key, indices in grouped(rows, ("source", "kind", "zone")).items():
        if np.bincount(labels[indices], minlength=2).min() >= MIN_CLASS:
            groups[key] = np.array(indices)
    scores = {k: defaultdict(list) for k in variants}
    overlap = {}
    for fold in range(FOLDS):
        weights = np.zeros(len(rows))
        tests = {}
        # In the source holdout, exclude the held-out rules' cards as subjects too.
        allowed = folds != fold
        if role == SOURCE:
            allowed &= ~np.isin(ids, held[assignment == fold])[targets]
        for key, group in groups.items():
            train = group[allowed[group]]
            counts = np.bincount(labels[train], minlength=2)
            if counts.min() > 0:
                weights[train] = 1 / counts[labels[train]]
            test = group[folds[group] == fold]
            if len(np.unique(labels[test])) == 2 and (role == SOURCE or counts.min() > 0):
                tests[key] = test
        train = weights > 0
        if role == SOURCE:
            seen = filters[np.unique(origins[train])].any(axis=0)
            for key, test in tests.items():
                requested = filters[origins[test[0]]]
                if requested.any():
                    overlap[key] = bool((requested & seen).any())
        for name, (src, x) in variants.items():
            w = fit(src[train], x[train], labels[train], weights[train] / weights.sum())
            for key, test in tests.items():
                values = ((src[test] @ w) * x[test]).sum(axis=1)
                diffs = values[labels[test] == 1, None] - values[labels[test] == 0]
                scores[name][key].append(float((diffs > 0).mean() + 0.5 * (diffs == 0).mean()))
    return {"/".join(k): dict(filtered=rows[g[0]]["filtered"], folds=len(scores[BASE][k]), seenFilter=overlap.get(k),
                              **{name: float(np.mean(results[k])) for name, results in scores.items()})
            for k, g in groups.items() if scores[BASE][k]}


def compare(data, role):
    runs = [probe(data, seed, role) for seed in SEEDS]
    summary = {}
    for flag, name in [(True, "tagFilters"), (False, "otherFilters")]:
        subset = sorted(set.intersection(*(set(run) for run in runs)))
        subset = [k for k in subset if runs[0][k]["filtered"] == flag]
        summary[name] = dict(queries=len(subset), **{
            model: [float(np.mean([run[k][model] for k in subset])) for run in runs]
            for model in (BASE, SHUFFLED, TAGS, BOTH)})
    if role == SOURCE:
        for seen, name in [(True, "seenFilter"), (False, "unseenFilter")]:
            cases = [result for run in runs for result in run.values() if result["seenFilter"] is seen]
            if cases:
                summary[name] = dict(cases=len(cases), **{
                    model: float(np.mean([result[model] for result in cases])) for model in (BASE, SHUFFLED, TAGS, BOTH)})
    return dict(summary=summary, runs=runs)


def analyze(data):
    conflicts = {field: collisions(data["rows"], field) for field in ("pair", "decision")}
    return dict(seeds=SEEDS, target=compare(data, TARGET), source=compare(data, SOURCE), conflicts=conflicts)


if __name__ == "__main__":
    directory = Path(sys.argv[1])
    result = analyze(json.loads((directory / "relations.json").read_text(encoding="utf8")))
    (directory / "report.json").write_text(json.dumps(result, indent=2), encoding="utf8")
    print(result[TARGET]["summary"], result[SOURCE]["summary"], {key: len(g) for key, g in result["conflicts"].items()})
