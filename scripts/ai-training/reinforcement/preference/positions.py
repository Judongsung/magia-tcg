"""Read verified, unlabelled decision archives and materialize a training subset."""
from collections import Counter
from hashlib import sha256
import json

POSITION_FORMAT = "preference-positions-v1"
MANIFEST = "manifest.json"
INDEX = "index.jsonl"
POSITIONS = "positions.jsonl"
STATIC_FILES = ("schedule.json", "policy.json", "reserved.json")


def read(path, expected):
    data = path.read_bytes()
    if sha256(data).hexdigest() != expected:
        raise ValueError(f"Checksum mismatch for {path}")

    return data


def inventory(folder):
    raw = (folder / MANIFEST).read_bytes()
    meta = json.loads(raw)
    if meta["format"] != POSITION_FORMAT:
        raise ValueError("Expected an unlabelled position archive")
    data = read(folder / INDEX, meta["files"][INDEX])
    rows = [json.loads(line) for line in data.splitlines()]
    if len(rows) != meta["count"]:
        raise ValueError("Position count differs from manifest")

    return meta, rows, sha256(raw).hexdigest()


def materialize(folder, destination, meta, rows, plan):
    selected = set(plan["ids"])
    lines = read(folder / POSITIONS, meta["files"][POSITIONS]).splitlines()
    index, positions = [], []
    seeds = set()
    for row, line in zip(rows, lines, strict=True):
        if row["id"] not in selected:
            continue
        position = json.loads(line)
        if any(position[k] != row[k] for k in ("id", "seed", "split", "turn", "owner", "step", "matchId")):
            raise ValueError("Position order or identity changed")
        if row["seed"] in seeds:
            raise ValueError("Multiple selections for one seed")
        seeds.add(row["seed"])
        index.append(dict(row, weight=1))
        positions.append(line)
    if len(index) != len(selected) or len(index) != plan["budget"]:
        raise ValueError("Missing or repeated selected position")

    destination.mkdir(parents=True)
    files = {}

    def save(name, data):
        (destination / name).write_bytes(data)
        files[name] = sha256(data).hexdigest()

    for name in STATIC_FILES:
        save(name, read(folder / name, meta["files"][name]))
    save(INDEX, b"".join(json.dumps(r, ensure_ascii=False).encode() + b"\n" for r in index))
    save(POSITIONS, b"\n".join(positions) + b"\n")
    count = len(index)
    totals = dict(meta["totals"], selected=count)
    result = dict(meta, files=files, count=count, maxPerGame=1, totals=totals,
                  perGame={0: totals["matches"] - count, 1: count}, selection=plan,
                  slots=Counter(r["slot"] for r in index),
                  reasons=Counter(tag for r in index for tag in r["reasons"]))
    (destination / MANIFEST).write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf8")
