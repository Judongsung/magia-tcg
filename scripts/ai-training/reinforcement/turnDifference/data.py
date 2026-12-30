"""Turn labels are sidecars. Only the public pre-decision rows reach the policy."""
from dataclasses import dataclass
from pathlib import Path
import json

import numpy as np

FORMAT = "turn-difference-v1"
TRAIN = "train"
VALIDATION = "validation"
BASE = "base"
CONTINUE = "continue"
LIMIT = "limit"
OMIT = frozenset(("no-pair", "sampled"))
IDENTITY = ("id", "stateHash", "candidateHash", "count", "seed", "batch", "owner", "t", "step", "matchId")
FEATURE_FLOOR = .25


def read_labels(folder, part, info, offsets, *, teacher):
    root = Path(folder)
    schema = json.loads((root / "target-schema.json").read_bytes())
    if len(schema["fields"]) != 24:
        raise ValueError("Each side must have 12 turn targets")
    if schema["format"] != FORMAT or schema["teacher"] != teacher:
        raise ValueError("Wrong training pair version or frozen teacher")
    with (root / (part + "-targets.jsonl")).open(encoding="utf8") as handle:
        rows = [json.loads(line) for line in handle]

    return align(schema, rows, part, info, offsets)


@dataclass(frozen=True)
class Labels:
    fields: tuple
    classes: tuple
    pair: np.ndarray
    end: np.ndarray
    delta: np.ndarray
    mask: np.ndarray
    rows: list
    skipped: dict


def align(schema, rows, part, info, offsets):
    fields, classes = tuple(schema["fields"]), tuple(schema["classes"])
    if (len(fields) != len(set(fields)) or not fields or len(set(classes)) != 4
            or set(classes) != {CONTINUE, "win", "loss", "draw"} or part not in (TRAIN, VALIDATION)):
        raise ValueError("Invalid labels schema")
    lookup = {r["id"]: r for r in rows}
    if (len(lookup) != len(rows) or len(offsets) != len(info) + 1 or offsets[0] != 0
            or not np.array_equal(np.diff(offsets), [r["count"] for r in info])):
        raise ValueError("Duplicate IDs or wrong candidate offsets")
    valid, skipped, pairs, outcomes, changes = [], {}, [], [], []
    for i, ref in enumerate(info):
        if ref["source"] != BASE:
            continue
        row = lookup.pop(ref["id"], None)
        if not row or row["source"] != BASE or any(row[k] != ref[k] for k in IDENTITY):
            raise ValueError("Mismatched turn labels for " + ref["id"])
        reason = row.get("skipped")
        if reason in OMIT and part == VALIDATION:
            skipped[reason] = skipped.get(reason, 0) + 1
            continue
        a, b = row["pair"]
        if (type(a) is not int or type(b) is not int or min(a, b) < 0 or a == b or
                max(a, b) >= row["count"] or offsets[i+1] - offsets[i] != row["count"]):
            raise ValueError("Illegal candidate index")
        branches = row["branches"]
        if reason == LIMIT and len(branches) == 2 and any(r.get("incomplete") for r in branches):
            skipped[reason] = skipped.get(reason, 0) + 1
            continue
        if reason is not None or len(branches) != 2 or any(r.get("incomplete") for r in branches):
            raise ValueError("Invalid incomplete pair")
        values = np.full((2, len(fields)), np.nan)
        for side, branch in enumerate(branches):
            if branch["end"] == CONTINUE:
                v = branch["values"]
                if len(v) != len(fields) or not all(x is None or
                        (type(x) in (int, float) and np.isfinite(x)) for x in v):
                    raise ValueError("Invalid public board")
                values[side] = v
            elif branch["values"] is not None:
                raise ValueError("Terminal boards must not be imputed")
        pairs.append((offsets[i] + a, offsets[i] + b))
        outcomes.append([classes.index(branch["end"]) for branch in branches])
        changes.append(values[1] - values[0])
        valid.append(row)
    if lookup or not valid or len({r["seed"] for r in valid}) != len(valid):
        raise ValueError("Unknown, empty or duplicated turn data")
    delta = np.stack(changes)

    return Labels(fields, classes, np.asarray(pairs, dtype=np.int64), np.asarray(outcomes, dtype=np.int64),
                  np.nan_to_num(delta), np.isfinite(delta), valid, skipped)


def signed_log(delta):
    return np.sign(delta) * np.log1p(np.abs(delta))


def scaling(delta, mask):
    """Fit on nonzero observations only, but keep *all* observed zeros in the loss."""
    changed = mask & (delta != 0)
    n = changed.sum(0)
    rms = np.sqrt(np.where(changed, signed_log(delta)**2, 0).sum(0) / np.maximum(n, 1))

    return np.maximum(FEATURE_FLOOR, rms), n > 0


def summary(data):
    count = np.bincount(data.end.ravel(), minlength=len(data.classes))
    fields = {k: dict(observed=int(mask.sum()), changed=int(np.count_nonzero(mask & (delta != 0))))
              for k, mask, delta in zip(data.fields, data.mask.T, data.delta.T, strict=True)}

    return dict(rows=len(data.rows), skipped=data.skipped, ends=dict(zip(data.classes, count.tolist())),
                differing=int(((data.delta != 0) & data.mask).any(1).sum()),
                terminalPairs=int((data.end != data.classes.index(CONTINUE)).any(1).sum()), fields=fields)
