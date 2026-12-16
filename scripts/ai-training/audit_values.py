"""Compare next-turn estimates to paired terminal outcomes on held-out games."""

from collections import defaultdict
from itertools import combinations
import json
from pathlib import Path
import sys

import numpy as np

from samples import TEST

BOOTSTRAPS = 10000
BOOTSTRAP_SEED = 139273
TOLERANCE = 1e-6
LARGE_GAP = 0.10


def decision(branch):
    estimates = np.array(branch["predicted"])
    same, fresh = np.array(branch["same"]), np.array(branch["independent"])
    terminal = np.array(branch["terminal"], dtype=bool)
    if (estimates.shape != same.shape or same.shape != terminal.shape
            or same.shape != (len(branch["seeds"]), len(branch["actions"]))
            or fresh.shape != (len(branch["fresh"]), len(branch["actions"]))
            or len(branch["actions"]) < 2 or not len(same) or not len(fresh)
            or not np.array_equal(estimates[terminal], same[terminal])
            or not np.all((estimates >= 0) & (estimates <= 1))
            or not all(np.isin(values, (0, .5, 1)).all() for values in (same, fresh))):
        raise ValueError("Invalid paired observations")
    predicted = estimates.mean(axis=0)
    actual = fresh.mean(axis=0)
    original = same.mean(axis=0)
    # Candidate zero is the prior policy's move. Retain it on a tie.
    pick = int(np.argmax(predicted >= predicted.max() - TOLERANCE))
    direct = int(original.argmax())
    gain = actual[pick] - actual[0]
    nonterminal = ~terminal

    return dict(predicted=predicted, actual=actual, original=original, pick=pick,
                gain=gain, directGain=actual[direct] - actual[0], sameGain=original[pick] - original[0],
                expectedGain=predicted[pick] - predicted[0], terminal=bool(terminal.any()),
                firstSeedCount=same.size, independentCount=fresh.size, leaves=int(nonterminal.sum()),
                squaredError=float(((estimates - same)[nonterminal] ** 2).sum()))


def ranking(rows, reference):
    counts = dict.fromkeys(("allTied", "top", "priorTop", "correct", "wrong", "actualTie", "estimateTie"), 0)
    for row in rows:
        values = row[reference]
        counts["allTied"] += int(np.ptp(values) == 0)
        counts["top"] += int(values[row["pick"]] == values.max())
        counts["priorTop"] += int(values[0] == values.max())
        for a, b in combinations(range(len(values)), 2):
            prediction = row["predicted"][a] - row["predicted"][b]
            truth = values[a] - values[b]
            if truth == 0:
                counts["actualTie"] += 1
            elif abs(prediction) <= TOLERANCE:
                counts["estimateTie"] += 1
            else:
                counts["correct" if prediction * truth > 0 else "wrong"] += 1
    return dict(counts)


def summarize(rows):
    if not rows:
        return None
    leaves = sum(r["leaves"] for r in rows)
    result = dict(positions=len(rows), changed=sum(r["pick"] != 0 for r in rows),
                  better=sum(int(r["gain"] > 0) for r in rows), worse=sum(int(r["gain"] < 0) for r in rows),
                  sameSeedRuns=sum(r["firstSeedCount"] for r in rows),
                  independentRuns=sum(r["independentCount"] for r in rows),
                  leaves=leaves, brier=sum(r["squaredError"] for r in rows) / leaves if leaves else None,
                  sameSeeds=ranking(rows, "original"), independent=ranking(rows, "actual"))
    for metric in ("expectedGain", "gain", "directGain", "sameGain"):
        result[metric] = float(np.mean([row[metric] for row in rows]))
    return result


def interval(blocks):
    # Resample complete original games, keeping both opening orders together.
    rng = np.random.default_rng(BOOTSTRAP_SEED)
    totals = np.zeros((BOOTSTRAPS, 3))
    for group in blocks:
        values = np.array([[sum(r["gain"] for r in rows), sum(r["directGain"] for r in rows), len(rows)]
                           for rows in group.values()])
        totals += values[rng.integers(len(values), size=(BOOTSTRAPS, len(values)))].sum(axis=1)
    changes = totals[:, :2] / totals[:, 2:]
    differences = changes[:, 1] - changes[:, 0]
    return np.quantile(np.column_stack((changes, differences)), [.025, .975], axis=0).T.tolist()


def matched(branch):
    """Compare old and independently seeded estimates on the same untouched outcomes."""
    count = len(branch["seeds"])
    held_out = dict(independent=branch["independent"][count:], fresh=branch["fresh"][count:])
    original = decision(dict(branch, **held_out))
    fresh = decision(dict(branch, **held_out, predicted=branch["newEstimates"], terminal=branch["newTerminal"],
                          same=branch["independent"][:count], seeds=branch["fresh"][:count]))
    return original, fresh


def read_audit(path, used):
    meta = json.loads((path.parent / "manifest.json").read_text(encoding="utf-8"))
    expected = {(item["seed"], side): item["deckIds"] for item in meta["schedule"]
                if item["split"] == TEST for side in (0, 1)}
    group = defaultdict(list)
    recorded = {}
    with (path.parent / (TEST + ".jsonl")).open(encoding="utf-8") as stream:
        for line in stream:
            game = json.loads(line)
            recorded[game["seed"], game["startingPlayer"]] = game["branches"]
    with path.open(encoding="utf-8") as stream:
        for line in stream:
            game = json.loads(line)
            key = game["seed"], game["starter"]
            if expected.pop(key, None) != game["decks"] or key not in recorded:
                raise ValueError("Unexpected test game")
            for branch, source in zip(game["branches"], recorded.pop(key), strict=True):
                if any(branch[field] != source[field] for field in ("turn", "owner", "actions", "seeds")):
                    raise ValueError("Unexpected test decision")
                for seed in branch["seeds"] + branch["fresh"]:
                    if seed in used:
                        raise ValueError("Repeated rollout seed")
                    used.add(seed)
                group[game["seed"]].append((decision(branch), *matched(branch)))
    if expected or recorded or not group:
        raise ValueError("Incomplete test schedule")
    return group


def comparison(blocks):
    rows = [r for group in blocks for game in group.values() for r in game]
    gain, direct, difference = interval(blocks)
    return dict(all=summarize(rows), gainCI=gain, directGainCI=direct, directMinusValueCI=difference,
                runs=[summarize([r for game in group.values() for r in game]) for group in blocks],
                nonterminal=summarize([r for r in rows if not r["terminal"]]),
                earlyResult=summarize([r for r in rows if r["terminal"]]),
                changed=summarize([r for r in rows if r["pick"]]),
                largeChange=summarize([r for r in rows if r["expectedGain"] >= LARGE_GAP]))


def report(paths):
    used = set()
    groups = [read_audit(path, used) for path in paths]
    result = {}
    for index, label in enumerate(("original", "originalOnHeldOut", "resampledOnHeldOut")):
        blocks = [{seed: [row[index] for row in rows] for seed, rows in group.items()} for group in groups]
        result[label] = comparison(blocks)

    # Use the same eight untouched outcomes on both sides of this contrast.
    differences = [{seed: [dict(gain=new["gain"] - old["gain"], directGain=new["directGain"] - old["directGain"])
                           for _, old, new in rows] for seed, rows in group.items()} for group in groups]
    result["resampledMinusOriginalCI"] = interval(differences)[0]
    return result


if __name__ == "__main__":
    if len(sys.argv) < 2:
        raise SystemExit("Expected one or more test audit JSONL files")
    print(json.dumps(report([Path(arg) for arg in sys.argv[1:]]), indent=2, allow_nan=False))
