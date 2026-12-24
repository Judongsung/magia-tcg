"""Report swapped-seat duels, resampling whole deck/seed fixtures."""
import argparse
from collections import Counter, defaultdict
import hashlib
import json
from pathlib import Path

import numpy as np

SEED = 62031
RESAMPLES = 20000
STARTS = (0, 1)
SCHEDULE = [(owner, start) for owner in STARTS for start in STARTS]


def fixtures(folder):
    config = json.loads((folder / "config.json").read_bytes())
    complete = json.loads((folder / "complete.json").read_bytes())
    groups = []
    seen = set()
    for marker in complete:
        if marker["identity"] != config or marker["offset"] != len(groups):
            raise ValueError("Unrelated evaluation results")
        source = folder / f"duels-{len(groups)}.jsonl"
        data = source.read_bytes()
        if hashlib.sha256(data).hexdigest() != marker["checksum"]:
            raise ValueError("Invalid evaluation checksum")
        rows = [json.loads(line) for line in data.splitlines()]
        if len(rows) != marker["size"]:
            raise ValueError("Missing duel")
        for start in range(0, len(rows), len(SCHEDULE)):
            group = rows[start:start+len(SCHEDULE)]
            seed = group[0]["seed"]
            if seed in seen or [(g["owner"], g["startingPlayer"]) for g in group] != SCHEDULE:
                raise ValueError("Incomplete seat or start swap")
            seen.add(seed)
            for g in group:
                winner = g["match"]["result"]["winner"]
                score = .5 if winner is None else int(winner == g["owner"])
                if (g["i"] != len(groups) or g["seed"] != seed or g["deckIds"] != group[0]["deckIds"]
                        or g["tier"] != group[0]["tier"] or score != g["points"]):
                    raise ValueError("Fixture or result mismatch")
            groups.append(group)
    if len(groups) != config["count"]:
        raise ValueError("Incomplete evaluation")

    return groups


def report(groups):
    scores = np.array([[g["points"] for g in group] for group in groups])
    rng = np.random.default_rng(SEED)
    # Preserve each replacement tier's size. The four seat/start combinations
    # for a deck pair must be resampled together.
    means = scores.mean(axis=1)
    tiers = np.asarray([g[0]["tier"] for g in groups])
    samples = np.zeros(RESAMPLES)
    for tier in np.unique(tiers):
        values = means[tiers == tier]
        samples += rng.choice(values, (RESAMPLES, len(values))).sum(axis=1)
    interval = np.quantile(samples / len(groups), [.025, .975])
    pairs, first, paths = Counter(), defaultdict(Counter), []
    for group in groups:
        for left, right in zip(group[:len(STARTS)], group[len(STARTS):], strict=True):
            points = left["points"] + right["points"]
            pairs[points] += 1
            a, b = left["actions"], right["actions"]
            for x, y in zip(a, b):
                if (x["turn"], x["owner"], x["step"]) != (y["turn"], y["owner"], y["step"]):
                    raise ValueError("Inconsistent state before first divergence")
                if x["action"] == y["action"]:
                    continue
                corrected, original = (x, y) if x["owner"] == left["owner"] else (y, x)
                paths.append(x["turn"])
                first[(original["action"]["type"], corrected["action"]["type"])][points] += 1
                break
            else:
                if len(a) != len(b) or points != 1 or left["match"]["stateHash"] != right["match"]["stateHash"]:
                    raise ValueError("Divergent outcomes with identical actions")

    changes = [dict(before=a, after=b, count=sum(tally.values()), byPairPoints=dict(tally))
               for (a, b), tally in first.items()]
    changes.sort(key=lambda item: -item["count"])

    return dict(fixtures=len(groups), games=int(scores.size), wins=int((scores == 1).sum()),
                draws=int((scores == .5).sum()), losses=int((scores == 0).sum()),
                rate=float(scores.mean()), interval=interval.tolist(), changedPaths=len(paths),
                medianFirstChange=float(np.median(paths)) if paths else None,
                byPairPoints=dict(pairs), firstChange=changes,
                unknownGames=sum(any(g["unknown"]) for group in groups for g in group))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("folder", type=Path)
    args = parser.parse_args()
    groups = fixtures(args.folder)
    tiers = sorted({g[0]["tier"] for g in groups})
    stats = report(groups)
    stats["tiers"] = {t: report([g for g in groups if g[0]["tier"] == t]) for t in tiers}
    (args.folder / "results.json").write_text(json.dumps(stats, indent=2, allow_nan=False), encoding="utf8")
    print(stats["wins"], "/", stats["games"], stats["rate"], stats["interval"])


if __name__ == "__main__":
    main()
