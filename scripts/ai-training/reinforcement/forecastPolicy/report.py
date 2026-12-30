"""Paired full-game results. Draws count as one half, paired starts stay together."""
from collections import Counter
import gzip
import itertools
import json
from pathlib import Path
import sys

import numpy as np

from .records import read, sha

NAMES = ("base", "control", "forecast")
PRIMARY = "forecast-control"
RESAMPLES = 20_000
CHUNK = 256
SEED = 823404


def interval(samples):
    samples = np.asarray(samples, dtype=float)
    if not len(samples) or not np.isfinite(samples).all():
        raise ValueError("Missing or invalid pairs")
    rng = np.random.default_rng(SEED)
    means = []
    for i in range(0, RESAMPLES, CHUNK):
        indices = rng.integers(0, len(samples), (min(CHUNK, RESAMPLES-i), len(samples)))
        means.extend(samples[indices].mean(axis=1))

    return np.quantile(means, [.025, .975]).tolist()


def compare(records, left, right):
    deltas = np.array([r["points"][left] - r["points"][right] for r in records])
    grouped = {}
    for row, delta in zip(records, deltas, strict=True):
        seats = grouped.setdefault(row["seed"], {})
        if row["first"] in seats:
            raise ValueError("Duplicate side of a matchup")
        seats[row["first"]] = delta
    if any(len(s) != 2 for s in grouped.values()):
        raise ValueError("Unpaired starting sides")
    means = np.array([sum(s.values())/2 for s in grouped.values()])

    return dict(difference=float(means.mean()), ci=interval(means), better=int((deltas > 0).sum()),
                worse=int((deltas < 0).sum()), equal=int((deltas == 0).sum()), pairs=len(means))


def stats(records):
    summary = {}
    for k in NAMES:
        points = [row["points"][k] for row in records]
        summary[k] = dict(win=points.count(1), draw=points.count(.5), loss=points.count(0),
                          score=sum(points)/len(points), games=len(points))

    return summary


def evaluation_stamp(root):
    checkpoint = sha((root / "fit/complete.json").read_bytes())
    hashes = read(root / "fit/complete.json")
    fit = read(root / "fit/report.json")
    for name, digest in hashes.items():
        if sha((root / "fit" / (name + ".json")).read_bytes()) != digest:
            raise ValueError(f"Changed policy artifact {name}")
    for report in [read(root / "parity.json"), read(root / "validation.json")["parityReport"]]:
        if report["checkpoint"] != checkpoint:
            raise ValueError("Different model in parity or tactical tests")
    for name in NAMES[1:]:
        actor = read(root / "fit" / (name + ".json"))
        if actor["epoch"] != fit["selected"] or actor["trainSha"] != fit["trainSha"]:
            raise ValueError("Actor, epoch and schedule mismatch")

    return dict(checkpoint=checkpoint, hashes=hashes, epoch=fit["selected"])


def games(root, checkpoint):
    plan = read(root / "test.json")
    manifest = read(root / "test/manifest.json")
    plan_sha = sha((root / "test.json").read_bytes())
    if manifest["plan"] != plan_sha or manifest["count"] != len(plan["schedule"])*2 or plan["split"] != "test":
        raise ValueError("Wrong evaluation plan")
    training = {r["seed"] for r in read(root / "train.json")["schedule"]}
    records, changes = [], Counter()
    for i, block in enumerate(manifest["results"]):
        filename = f"{i:04}.json.gz"
        raw = (root / "test" / filename).read_bytes()
        if (block["file"] != filename or block["batch"] != i or block["plan"] != plan_sha
                or sha(raw) != block["sha"]):
            raise ValueError("Inconsistent evaluation shard")
        series = json.loads(gzip.decompress(raw))
        if block["games"] != len(series):
            raise ValueError("Incorrect batch size")
        for game in series:
            if game["checkpoint"] != checkpoint:
                raise ValueError("Game was measured with a different pair of models")
            n = len(records)
            fixture = plan["schedule"][n//2]
            seat = game["seat"]
            if fixture["seed"] in training or seat != n//2 % 2 or fixture["split"] != "test":
                raise ValueError("Overlapping seed, wrong partition or incorrect seat")
            points, hashes = {}, {}
            for name in NAMES:
                data = game["matches"][name]
                match = data["match"]
                if (match["matchId"] != n+1 or match["startingPlayer"] != n % 2 or match.get("error")
                        or match["deckIds"] != fixture["deckIds"] or match["seed"] != fixture["seed"]
                        or not match["result"] or match["actionCount"] != len(data["actions"])):
                    raise ValueError("Unexpected game identity or incomplete match")
                winner = match["result"]["winner"]
                if winner not in (None, 0, 1):
                    raise ValueError("Invalid outcome")
                points[name] = .5 if winner is None else int(winner == seat)
                hashes[name] = match["stateHash"]
            rows = game["cases"]
            flags = {}
            for a, b in itertools.combinations([*NAMES, "masked"], 2):
                key = b + "-" + a
                count = sum(r["top"][a] != r["top"][b] for r in rows)
                changes[key] += count
                flags[key] = count
            changes["total"] += len(rows)
            records.append(dict(seed=fixture["seed"], first=n % 2 == seat, family=game["family"],
                                tier=fixture["tier"], points=points, hashes=hashes, moves=flags, decisions=len(rows)))
    if len(records) != manifest["count"] or len({r["seed"] for r in records}) * 2 != manifest["count"]:
        raise ValueError("Incomplete held-out schedule")

    return records, dict(changes), manifest["seconds"]


def report(root):
    stamp = evaluation_stamp(root)
    records, movement, seconds = games(root, stamp["checkpoint"])
    pairs = {b+"-"+a: compare(records, b, a) for a, b in itertools.combinations(NAMES, 2)}
    groups = {k: {str(g): stats([r for r in records if r[k] == g]) for g in sorted({r[k] for r in records})}
              for k in ("first", "family", "tier")}
    families = groups["family"]
    macro = {k: float(np.mean([s[k]["score"] for s in families.values()])) for k in NAMES}
    result = dict(**stamp, summary=stats(records), pairs=pairs, subsets=groups, macro=macro, movement=movement,
                  bootstrap=dict(seed=SEED, count=RESAMPLES, unit="paired-seed"), evaluationSeconds=seconds)
    with (root / "paired-games.jsonl").open("x", encoding="utf-8") as f:
        for row in records:
            print(json.dumps(row, ensure_ascii=False), file=f)
    with (root / "comparison.json").open("x", encoding="utf-8") as f:
        json.dump(result, f, ensure_ascii=False, allow_nan=False, indent=2)
    print("E34", result["summary"], "primary", pairs[PRIMARY], "choices", movement)


if __name__ == "__main__":
    report(Path(sys.argv[1]))
