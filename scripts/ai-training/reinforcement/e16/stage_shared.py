"""Measure head-only discrepancies and identify card-copy ties in the independent replays."""
import argparse
import json
from pathlib import Path

import torch

from stage_summary import TOLERANCE, restore_heads, save


def detail(row, a, b):
    first, second = (dict(row["moves"][i]) for i in (a, b))
    x, y = (move.pop("instanceId", None) for move in (first, second))
    card = row["hand"].get(str(x))
    copy = x != y and first == second and card and card == row["hand"].get(str(y))

    return dict(id=row["id"], step=row["step"], moves=[row["moves"][a], row["moves"][b]],
                copyOf=card if copy else None)


@torch.no_grad()
def check(base, run):
    heads, expected = restore_heads(base, run)
    summary = json.loads((run / "summary.json").read_bytes())["models"]
    result = {k: dict(maxError=0., shared=[], independent=[]) for k in expected}
    ties = {key: {(t["id"], t["step"]): t for t in r["ties"]} for key, r in summary.items()}
    with (run / "features.jsonl").open() as data, (run / "validation.jsonl").open() as audit:
        for line, scores in zip(data, audit, strict=True):
            row, scored = json.loads(line), json.loads(scores)
            if (any(row[k] != scored[k] for k in ("id", "step", "order"))
                    or row["scores"] != scored["scores"]["base"]):
                raise ValueError("Different input or encoder")
            for key, stats in result.items():
                tie = ties[key].pop((row["id"], row["step"]), None)
                if tie:
                    stats["independent"].append(detail(row, tie["python"], tie["typescript"]))
            n = len(row["scores"])
            features = (torch.tensor([row["regions"]]), torch.tensor(row["actions"]), torch.tensor([row["context"]]),
                        torch.tensor(row["scores"]), torch.zeros(n, dtype=torch.long))
            for name, model in heads.items():
                actual = model(*features)
                reference = torch.tensor(scored["scores"][name])
                error = float((actual - reference).abs().max())
                if not error < TOLERANCE:
                    raise ValueError(f"Shared feature mismatch for {name}")
                stats = result[name]
                stats["maxError"] = max(stats["maxError"], error)
                a, b = int(actual.argmax()), int(reference.argmax())
                if a != b:
                    stats["shared"].append(detail(row, a, b))
    if any(ties.values()):
        raise ValueError("Unmatched ties")
    for key, record in result.items():
        print(key, record["maxError"], len(record["independent"]), len(record["shared"]),
              {t["copyOf"] for field in ("independent", "shared") for t in record[field]})
    save(run / "shared.json", result)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("base", type=Path)
    parser.add_argument("run", type=Path)
    args = parser.parse_args()
    check(args.base, args.run)
