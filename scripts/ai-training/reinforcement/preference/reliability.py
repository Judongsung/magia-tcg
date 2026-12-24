"""Measure whether an observed preference survives independent paired continuations."""
import argparse
from collections import Counter
import hashlib
import json
from pathlib import Path

import numpy as np

SEED = 62034
LABEL_ROUNDS = 2
RESAMPLES = 20000
INTERVAL = (.025, .975)
KEYS = ("matchId", "step", "seed", "turn", "owner", "label", "actions", "tier", "sameSource")


def read_rounds(folder, limit=None):
    manifest = json.loads((folder / "complete.json").read_bytes())
    identity = json.loads((folder / "config.json").read_bytes())
    if manifest["identity"] != identity or len(manifest["checksums"]) != identity["rounds"]:
        raise ValueError("Incomplete repeat collection")
    if limit is not None and not 1 <= limit <= identity["rounds"]:
        raise ValueError("Insufficient repeats")
    columns, keys, used = [], [], set()
    unknown = 0
    for i, checksum in enumerate(manifest["checksums"][:limit]):
        data = (folder / f"round-{i}.jsonl").read_bytes()
        if hashlib.sha256(data).hexdigest() != checksum:
            raise ValueError(f"Repeat checksum mismatch at {i}")
        rows = [json.loads(line) for line in data.splitlines()]
        current = [{k: r[k] for k in KEYS} for r in rows]
        if i == 0:
            keys = current
        if (len(rows) != identity["pairs"] or current != keys
                or len({r["seed"] for r in rows}) != len(rows)):
            raise ValueError(f"Changed or duplicate cases at {i}")
        for r in rows:
            draws = (r["seeds"]["battle"], r["seeds"]["policy"])
            for draw in draws:
                key = (r["seed"], draw)
                if not 0 < draw < 2**32 or key in used:
                    raise ValueError("Repeated or invalid RNG state")
                used.add(key)
            left, right = [p["result"]["winner"] for p in r["paths"]]
            if not all(w in (0, 1, None) for w in (left, right)) or r["owner"] not in (0, 1):
                raise ValueError("Invalid winner or seat")
            a, b = [.5 if w is None else int(w == r["owner"]) for w in (left, right)]
            if (r["round"] != i or r["label"] not in (-1, 1) or b-a != r["points"]
                    or r["aligned"] != r["label"] * (b-a)):
                raise ValueError("Malformed comparison")
            unknown += sum(bool(p["unknown"]) for p in r["paths"])
        columns.append([r["aligned"] for r in rows])

    return keys, np.asarray(columns, dtype=float).T, unknown


def counts(deltas):
    return dict(same=int((deltas > 0).sum()), tied=int((deltas == 0).sum()), opposite=int((deltas < 0).sum()))


def interval(values):
    use = values[np.isfinite(values)]
    return np.quantile(use, INTERVAL).tolist() if len(use) else None


def summarize(matrix):
    if not matrix.size or matrix.ndim != 2 or not np.isin(matrix, [-1, -.5, 0, .5, 1]).all():
        raise ValueError("Invalid paired score differences")
    total = matrix.sum(axis=1)
    positive = (matrix > 0).sum(axis=1)
    negative = (matrix < 0).sum(axis=1)
    decisive = positive + negative
    # Sample whole positions. Multiple repeats from the same hidden state
    # are not independent examples of how labels behave in different games.
    rng = np.random.default_rng(SEED)
    idx = rng.integers(len(total), size=(RESAMPLES, len(total)))
    sampled = decisive[idx].sum(axis=1)
    rate = positive[idx].sum(axis=1) / np.where(sampled, sampled, np.nan)
    result = dict(positions=counts(total), pairs=counts(matrix),
                  noSignal=int((decisive == 0).sum()), bothDirections=int(((positive > 0) & (negative > 0)).sum()),
                  decisiveCounts=dict(sorted(Counter(decisive.tolist()).items())),
                  agreement=float(positive.sum() / decisive.sum()) if decisive.sum() else None,
                  agreementInterval=interval(rate), meanDelta=float(matrix.mean()),
                  deltaInterval=interval(total[idx].mean(axis=1) / matrix.shape[1]))
    if matrix.shape[1] % 2 == 0:
        first, last = np.split(matrix, 2, axis=1)
        a, b = first.sum(axis=1), last.sum(axis=1)
        # Both predictors must be judged on the same roots. The first half
        # has no preference when the two scores are equal.
        keep = a != 0
        result["halves"] = dict(first=counts(a), last=counts(b), cross=counts(a*b),
                                undecidedFirst=int((~keep).sum()), originalOnKept=counts(b[keep]),
                                majorityOnKept=counts(np.sign(a[keep])*b[keep]))

    return result


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("folder", type=Path)
    folder = parser.parse_args().folder
    keys, values, unknown = read_rounds(folder)
    stats = summarize(values)
    stats.update(roots=len(keys), rounds=values.shape[1], unknownPaths=unknown)
    mask = np.array([row["sameSource"] for row in keys])
    for name, keep in (("sameSource", mask), ("otherSource", ~mask)):
        if keep.any():
            stats[name] = summarize(values[keep])
    details = [dict(**key, **counts(row), meanDelta=float(row.mean()), repeats=row.tolist())
               for key, row in zip(keys, values, strict=True)]
    (folder / "cases.json").write_text(json.dumps(details, indent=2, allow_nan=False), encoding="utf8")
    (folder / "results.json").write_text(json.dumps(stats, indent=2, allow_nan=False), encoding="utf8")
    print(json.dumps(stats))


if __name__ == "__main__":
    main()
