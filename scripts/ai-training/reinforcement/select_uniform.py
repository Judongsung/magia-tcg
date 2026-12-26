"""Choose paired training positions before simulation, balancing archetype x stage."""
import argparse
from collections import Counter, defaultdict
from hashlib import sha256
from itertools import product
import json
from pathlib import Path

import numpy as np

from preference.filters import PHASES, archetypes
from preference.positions import inventory, materialize
from value_data import TRAIN

STARTS = ("first", "second")
BOARDS = ("ahead", "even", "behind")
DEFAULT_BUDGET = 600


def groups(rows, names):
    buckets = defaultdict(list)
    for i, row in enumerate(rows):
        buckets[tuple(row[k] for k in names)].append(i)

    return buckets


def quota_limits(rows, budget, *, stratify_starts=False):
    """Enumerate the same bounds when solving or checking a frozen allocation."""
    dimensions = dict(arch=sorted({r["arch"] for r in rows}), phase=PHASES, start=STARTS, board=BOARDS)
    margins = [("arch",), ("phase",), ("arch", "phase"), ("start",), ("start", "phase")]
    if stratify_starts:
        margins.extend([("arch", "start"), ("arch", "phase", "start")])
    if "board" in rows[0]:
        margins.extend([("start", "board"), ("start", "board", "phase")])
    for names in margins:
        buckets = groups(rows, names)
        keys = list(product(*(dimensions[k] for k in names)))
        base, extra = divmod(budget, len(keys))
        for key in keys:
            yield key, buckets[key], base, base + int(extra > 0)


def select(rows, budget=DEFAULT_BUDGET, previous=(), *, stratify_starts=False):
    """Constrain both marginals and their cross product. Never repeat a source seed."""
    from scipy.optimize import Bounds, LinearConstraint, milp
    from scipy.sparse import coo_matrix

    if budget < 1 or not rows:
        raise ValueError("Expected a positive budget and training offers")
    rows = sorted(rows, key=lambda row: row["id"])
    if len({r["id"] for r in rows}) != len(rows):
        raise ValueError("Duplicate position")
    has_board = "board" in rows[0]
    for r in rows:
        if r["split"] != TRAIN or r["phase"] not in PHASES or r["start"] not in STARTS:
            raise ValueError(f"Invalid training position {r['id']}")
        if ("board" in r) != has_board or (has_board and r["board"] not in BOARDS):
            raise ValueError("Inconsistent board standings")
    entries, columns, lower, upper = [], [], [], []

    def constrain(indices, low, high):
        entries.extend([len(lower)] * len(indices))
        columns.extend(indices)
        lower.append(low)
        upper.append(high)

    constrain(range(len(rows)), budget, budget)
    for ids in groups(rows, ["seed"]).values():
        if len(ids) > 1:
            constrain(ids, 0, 1)

    # Rounding each quota independently can change the total or favour one
    # stage. Solve them together, including both starts and board standings.
    for key, ids, low, high in quota_limits(rows, budget, stratify_starts=stratify_starts):
        available = len({rows[i]["seed"] for i in ids})
        if available < low:
            raise ValueError(f"Need {low} distinct seeds for {key}, found {available}")
        constrain(ids, low, high)

    matrix = coo_matrix((np.ones(len(entries)), (entries, columns)), shape=(len(lower), len(rows)))
    # Prefer reusable positions, then lower ID ranks. Multiple allocations may have the same rank sum.
    old = set(previous)
    cost = np.array([int(r["id"] not in old) for r in rows], dtype=float)
    cost += np.arange(len(rows)) / (len(rows) * (budget + 1))
    if stratify_starts and not old:
        cost = np.arange(len(rows), dtype=float)
    solution = milp(cost, integrality=1, bounds=Bounds(0, 1),
                    constraints=LinearConstraint(matrix, lower, upper), options={"mip_rel_gap": 0.0 if stratify_starts else 0.001})
    if solution.x is None:
        raise ValueError(f"Insufficient joint coverage for {budget} positions. {solution.message}")
    chosen = np.rint(solution.x).astype(int)
    counts = matrix @ chosen
    if not (np.all(counts >= lower) and np.all(counts <= upper)):
        raise ValueError("Rounded selection violates quotas")

    return [row for row, keep in zip(rows, chosen, strict=True) if keep]


def prepare(rows, families, archive=False):
    for row in rows:
        family = families.get(row["strategy"], row["strategy"])
        if archive:
            # The original extractor only admits actions on the owner's turn.
            stages = [k for k in PHASES if k in row["tags"]]
            if len(stages) != 1:
                raise ValueError(f"Ambiguous turn stage {row['id']}")
            yield dict(row, arch=family, phase=stages[0], start=STARTS[(row["turn"] - 1) % len(STARTS)])
        else:
            if row.get("arch", family) != family or not row["primary"] or row["atLimit"]:
                raise ValueError(f"Unexpected source or truncated choice {row['id']}")
            yield dict(row, arch=family)


def proposal_rows(path):
    digest = sha256()
    records = []
    with path.open("rb") as stream:
        for line in stream:
            digest.update(line)
            record = json.loads(line)
            records.append(record.get("proposal", record))

    return records, digest.hexdigest()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("proposals", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--budget", type=int, default=DEFAULT_BUDGET)
    parser.add_argument("--previous", type=Path, help="Unlabelled index to prefer when retaining controls")
    args = parser.parse_args()
    families = archetypes()
    old = set()
    if args.previous:
        with args.previous.open(encoding="utf-8") as stream:
            old = {json.loads(line)["id"] for line in stream}
    archive = args.proposals.is_dir()
    if archive:
        meta, source, digest = inventory(args.proposals)
    else:
        source, digest = proposal_rows(args.proposals)
    records = list(prepare(source, families, archive))
    picked = select(records, args.budget, old)
    result = dict(source=digest, available=len(records), budget=len(picked),
                  kept=sum(row["id"] in old for row in picked), ids=[row["id"] for row in picked])
    for name in ("arch", "phase", "start", "board"):
        if name in picked[0]:
            result[name] = Counter(row[name] for row in picked)
    result["cells"] = {a: Counter(r["phase"] for r in picked if r["arch"] == a) for a in sorted(result["arch"])}
    if archive:
        materialize(args.proposals, args.output, meta, source, result)
    else:
        with args.output.open("x", encoding="utf-8") as stream:
            json.dump(result, stream, ensure_ascii=False, indent=2)
    print({k: v for k, v in result.items() if k not in ("ids", "cells")})


if __name__ == "__main__":
    main()
