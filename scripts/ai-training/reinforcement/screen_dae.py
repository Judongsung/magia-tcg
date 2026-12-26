"""Freeze label-blind DAE shortlists, then audit them against existing paired continuations."""
import argparse
from collections import Counter
from hashlib import sha256
import json
from math import comb
from pathlib import Path
import sys
import tarfile

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from dae.screening import DEFAULT_BUDGET, HEADS, SEED, STRATA, selections, verify_training
from preference.examples import points
from preference.positions import MANIFEST, read
from preference.reliability import INTERVAL, LABEL_ROUNDS
from select_uniform import groups

COMPLETE = "complete.json"
PROTOCOL = "methods.tar.gz"
ROLLOUT = "paired.mjs"
SELECT = "select"
AUDIT = "audit"
ALTERNATIVE = "alternative"
CURRENT = "current"
REVERSED = "reversed"
INCONCLUSIVE = "inconclusive"


def freeze(source, folders, budget):
    raw = source.read_bytes()
    scores = json.loads(raw)
    if tuple(scores["heads"]) != HEADS or len({h["digest"] for h in scores["heads"].values()}) != len(HEADS):
        raise ValueError("Expected four distinct ordered DAE heads")
    rows = scores["rows"]
    indices = verify_training(rows, scores["heads"], folders)
    methods, quotas = selections(rows, budget)
    cells = [[*key, count] for key, count in sorted(quotas.items())]

    return dict(scores=sha256(raw).hexdigest(), inputs=indices, seed=SEED, budget=budget, quotas=cells, methods=methods)


def rollout_key(folder, scores):
    # E16 binds the rollout script bytes and position manifest in a single digest.
    raw = read(folder / MANIFEST, scores["manifest"])
    manifest = json.loads(raw)
    if manifest["models"][manifest["follow"]] != scores["policy"]:
        raise ValueError("Wrong continuation policy")
    with tarfile.open(folder / PROTOCOL, "r:gz") as archive:
        scripts = [m for m in archive if m.isfile() and Path(m.name).name == ROLLOUT]
        if len(scripts) != 1:
            raise ValueError("Expected one archived rollout script")
        with archive.extractfile(scripts[0]) as script:
            return sha256(raw + script.read()).hexdigest()


def classify(row, label):
    left, right = row["original"], row["alternative"]
    if (label["id"] != row["id"] or left == right or row["pick"] not in (left, right)
            or len(row["draws"]) != 2 * LABEL_ROUNDS or len(set(row["draws"])) != len(row["draws"])):
        raise ValueError("Invalid position or comparison")
    # Recorded deltas point from E16-A to its alternative. Orient them from E12-C instead.
    sign = 1 if row["pick"] == left else -1
    samples = label["samples"]
    changes = []
    for sample, draw in zip(samples, row["draws"][:len(samples)], strict=True):
        a, b = sample["lines"]
        if sample["seed"] != draw or [a["idx"], b["idx"]] != [left, right]:
            raise ValueError("Continuation seeds or paired actions changed")
        delta = points(b["result"]["winner"], row["owner"]) - points(a["result"]["winner"], row["owner"])
        if sample["delta"] != delta:
            raise ValueError("Recorded and recomputed result disagree")
        changes.append(sign * delta)
    initial = changes[:LABEL_ROUNDS]
    if len(changes) != LABEL_ROUNDS * (2 if any(initial) else 1):
        raise ValueError("Expected adaptive paired continuations")
    first, repeat = sum(initial), sum(changes[LABEL_ROUNDS:])
    if not first or not repeat:
        status = INCONCLUSIVE
    elif first * repeat < 0:
        status = REVERSED
    else:
        status = ALTERNATIVE if first > 0 else CURRENT

    return dict(status=status, first=first, repeat=repeat, pairs=len(changes))


def random_reference(rows, outcomes, quotas):
    """Exact count distribution under independent uniform draws within each fixed stratum."""
    mass = np.ones(1)
    for key, indices in groups(rows, STRATA).items():
        n, k = len(indices), quotas[key]
        hits = sum(outcomes[rows[i]["id"]]["status"] == ALTERNATIVE for i in indices)
        probabilities = [comb(hits, j) * comb(n - hits, k - j) / comb(n, k) for j in range(k + 1)]
        mass = np.convolve(mass, probabilities)
    low, high = np.searchsorted(mass.cumsum(), INTERVAL)

    return dict(expected=float(mass @ np.arange(len(mass))), interval=[int(low), int(high)], mass=mass.tolist())


def summarize(ids, records, outcomes):
    counts = Counter(outcomes[i]["status"] for i in ids)
    pairs = sum(outcomes[i]["pairs"] for i in ids)
    hits = [records[i] for i in ids if outcomes[i]["status"] == ALTERNATIVE]

    return dict(count=len(ids), pairs=pairs, per100Pairs=100 * len(hits) / pairs,
                alternative=len(hits), current=counts[CURRENT], reversed=counts[REVERSED],
                inconclusive=counts[INCONCLUSIVE], starts=Counter(r["start"] for r in hits),
                phases=Counter(r["phase"] for r in hits), archetypes=Counter(r["arch"] for r in hits))


def audit(source, path, positions, labels):
    raw = path.read_bytes()
    plan = json.loads(raw)
    scores = json.loads(read(source, plan["scores"]))
    rows, methods = scores["rows"], plan["methods"]
    records = {r["id"]: r for r in rows}
    expected, quotas = selections(rows, plan["budget"], fixed=plan["quotas"])
    if plan["seed"] != SEED or expected != methods:
        raise ValueError("Selection differs from the frozen blind rule")
    key_digest = rollout_key(positions, scores)
    meta = (labels / COMPLETE).read_bytes()
    index = json.loads(meta)
    if index["key"] != key_digest:
        raise ValueError("Results belong to another position or rollout archive")
    outcomes = {}
    for key, row in records.items():
        if len(key) != 64 or not all(ch in "0123456789abcdef" for ch in key):
            raise ValueError("Invalid decision ID")
        name = key + ".json"
        label = json.loads(read(labels / name, index["files"][name]))
        if label["key"] != index["key"]:
            raise ValueError("Mixed continuation archives")
        outcomes[key] = classify(row, label)
    reference = random_reference(rows, outcomes, quotas)
    results = {name: summarize(ids, records, outcomes) for name, ids in methods.items()}
    for stats in results.values():
        stats["randomAtLeast"] = sum(reference["mass"][stats["alternative"]:])

    return dict(plan=sha256(raw).hexdigest(), labels=sha256(meta).hexdigest(), excluded=scores["excluded"],
                pool=summarize(records, records, outcomes), random=reference, methods=results, outcomes=outcomes)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    select = commands.add_parser(SELECT)
    select.add_argument("scores", type=Path)
    select.add_argument("output", type=Path)
    select.add_argument("inputs", type=Path, nargs="+")
    select.add_argument("--budget", type=int, default=DEFAULT_BUDGET)
    check = commands.add_parser(AUDIT)
    for name in ("scores", "plan", "positions", "labels", "output"):
        check.add_argument(name, type=Path)
    args = parser.parse_args()
    if args.command == SELECT:
        result = freeze(args.scores, args.inputs, args.budget)
        print("Frozen", args.budget, "per method", result["scores"])
    else:
        result = audit(args.scores, args.plan, args.positions, args.labels)
        print("Expected random hits", result["random"]["expected"], result["random"]["interval"])
        for name, values in result["methods"].items():
            print(name, values["alternative"], "hits in", values["count"], "decisions,", values["pairs"], "pairs")
    with args.output.open("x", encoding="utf8") as stream:
        json.dump(result, stream, ensure_ascii=False, indent=2, allow_nan=False)


if __name__ == "__main__":
    main()
