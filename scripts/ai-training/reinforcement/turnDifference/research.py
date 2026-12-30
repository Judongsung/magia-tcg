"""Independent E31-A comparison. The research criterion does not change match eligibility."""
from collections import defaultdict
import numpy as np

from .probe import INTERVAL_SEED, BOOTSTRAPS, CHUNK

CONTROL = "A"
CANDIDATE = "B"
LOST = {"immediate", "delayed"}
WON = "won"
ENDS = LOST | {WON, "ended", "draw"}
BASELINE = dict(immediate=6, lost=11, won=30, tactics=164)
TRACKED_TACTICS = (39, 107)


def counts(rows, passed):
    return dict(immediate=sum(x["status"] == "immediate" for x in rows),
                lost=sum(x["status"] in LOST for x in rows),
                won=sum(x["status"] == WON for x in rows), tactics=passed)


def compare(rows, decisions, cases):
    selected = {key: {} for key in (CONTROL, CANDIDATE)}
    for r in rows:
        if r["kind"] != "validation" or r["model"] not in selected:
            continue
        group = selected[r["model"]]
        if r["id"] in group or r["status"] not in ENDS:
            raise ValueError("Duplicate or unfinished turn")
        group[r["id"]] = r
    ref, new = selected[CONTROL], selected[CANDIDATE]
    if len(cases) != 198 or len(ref) != 246 or ref.keys() != new.keys():
        raise ValueError("Wrong evaluation split")
    summary = {k: counts(x.values(), sum(c["passed"][k] for c in cases)) for k, x in selected.items()}
    a, b = summary[CONTROL], summary[CANDIDATE]
    if a != BASELINE or any(decisions[k]["tactics"] != summary[k]["tactics"] for k in summary):
        raise ValueError("E31-A outcomes changed or tactic counts disagree")

    def net(x):
        return int(x["status"] == WON) - int(x["status"] in LOST)

    seeds = defaultdict(list)
    changes = []
    for uid, left in ref.items():
        right = new[uid]
        if any(left[k] != right[k] for k in ("seed", "step", "owner", "stateHash", "candidateHash")):
            raise ValueError("Unpaired E32 outcome")
        seeds[left["seed"]].append(net(right) - net(left))
        if left["status"] != right["status"]:
            changes.append(dict(id=uid, before=left["status"], after=right["status"]))
    if len(seeds) != 69:
        raise ValueError("Unexpected validation seed count")
    groups = [seeds[k] for k in sorted(seeds)]
    size, delta = np.array([len(g) for g in groups]), np.array([sum(g) for g in groups])
    rng = np.random.default_rng(INTERVAL_SEED)
    draws = []
    for i in range(0, BOOTSTRAPS, CHUNK):
        indices = rng.integers(len(groups), size=(min(CHUNK, BOOTSTRAPS-i), len(groups)))
        draws.append(delta[indices].sum(1) / size[indices].sum(1))
    passed = (b["immediate"] <= a["immediate"] and b["lost"] <= a["lost"]
              and b["tactics"] >= a["tactics"] and b["won"]-b["lost"] > a["won"]-a["lost"])

    return dict(counts=summary, researchPassed=passed, playMatches=CANDIDATE in decisions["qualified"],
                netRateDelta=float(delta.sum()/size.sum()),
                netRateCI95=np.quantile(np.concatenate(draws), [.025, .975]).tolist(),
                critical={str(i): cases[i-1]["passed"] for i in TRACKED_TACTICS}, transitions=changes)
