"""Paired comparison. Keep the two starts together and preserve family/tier counts."""
from collections import defaultdict
import argparse
import gzip
import json
from pathlib import Path

import numpy as np

from .storage import digest, read, save

NAMES = ("E12-C", "E34", "E36-A", "E36-H")
RESAMPLES = 20_000
SEED = 823602


def outcomes(root):
    fixtures = read(root / "evaluation.json")["fixtures"]
    if len(fixtures) != 288 or len({f["seed"] for f in fixtures}) != len(fixtures):
        raise ValueError("Expected 288 different test seeds")
    binding = None
    events = []
    for index, f in enumerate(fixtures):
        with gzip.open(root / "duels" / f"{index}.json.gz") as stream:
            games = json.load(stream)
        if len(games) != 2*len(NAMES):
            raise ValueError("Incomplete matchup")
        seat = f["seat"]
        scores = np.zeros((len(NAMES), 2))
        for i, g in enumerate(games):
            binding = binding or g["stamp"]
            m = g["match"]
            k, start = divmod(i, 2)
            if (g["stamp"] != binding or g["variant"] != NAMES[k] or g["seat"] != seat
                    or g["family"] != f["family"] or g["tier"] != f["tier"] or m.get("error")
                    or m["deckIds"] != [d["id"] for d in f["decks"]] or m["seed"] != f["seed"]
                    or m["startingPlayer"] != (seat ^ start) or m["actionCount"] != len(g["actions"])):
                raise ValueError(f"Mismatched evaluation input: {index}/{i}")
            winner = m["result"]["winner"]
            scores[k, start] = .5 if winner is None else float(winner == seat)
        events.append((f["family"], f["tier"], scores))
    return binding, events


def compare(events):
    groups = defaultdict(list)
    for family, tier, data in events:
        groups[family, tier].append(data)
    if len(groups) != 48 or {len(v) for v in groups.values()} != {6}:
        raise ValueError("Unbalanced benchmark")
    score = np.stack([np.stack(groups[key]) for key in sorted(groups)])
    rng = np.random.default_rng(SEED)
    samples = []
    for start in range(0, RESAMPLES, 256):
        which = rng.integers(0, 6, (min(256, RESAMPLES-start), len(groups), 6))
        samples.append(score[np.arange(len(groups))[None, :, None], which].mean(axis=(1, 2)))
    samples = np.vstack(samples)
    result, paired = {}, {}
    for i, name in enumerate(NAMES):
        row = score[:, :, i]
        result[name] = dict(wins=int((row == 1).sum()), draws=int((row == .5).sum()),
                            losses=int((row == 0).sum()), points=float(row.mean()),
                            byStart=row.mean(axis=(0, 1)).tolist())
        if i == len(NAMES)-1:
            continue
        gaps = samples[:, -1]-samples[:, i]
        delta = score[:, :, -1]-row
        paired[name] = dict(difference=float(delta.mean()), byStart=delta.mean(axis=(0, 1)).tolist(),
                            interval=np.quantile(gaps.mean(1), [.025, .975]).tolist(),
                            intervalsByStart=np.quantile(gaps, [.025, .975], axis=0).T.tolist(),
                            lossToWin=int((delta == 1).sum()), winToLoss=int((delta == -1).sum()))
    families = {}
    for family in sorted({k[0] for k in groups}):
        data = np.stack([x for k, _, x in events if k == family])
        families[family] = dict(zip(NAMES, data.mean(0).tolist(), strict=True))
    return dict(models=result, humanMinus=paired, familyByStart=families, resamples=RESAMPLES, seed=SEED)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    folder = parser.parse_args().root
    stamp, events = outcomes(folder)
    report = dict(stamp=stamp, plan=digest(folder/"evaluation.json"), **compare(events))
    save(folder/"comparison.json", report)
    print(report["models"], report["humanMinus"])
