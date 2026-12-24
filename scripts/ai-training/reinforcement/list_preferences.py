"""Browse decision types without loading a model or creating an embedding cache."""
import argparse
from collections import Counter
from hashlib import sha256
import json
from pathlib import Path

from preference.filters import archetypes, arguments, matches
from preference.reliability import LABEL_ROUNDS, read_rounds
from value_data import TRAIN, VALIDATION

INDEX = "index.jsonl"
REPEATS = "repeat"
TOTAL = "total"


def rows(folder):
    manifest = json.loads((folder / "manifest.json").read_bytes())
    data = (folder / INDEX).read_bytes()
    if sha256(data).hexdigest() != manifest["files"][INDEX]:
        raise ValueError("Archive index checksum mismatch")
    entries = [json.loads(line) for line in data.splitlines()]
    if len(entries) != manifest["count"] or len(set(r["id"] for r in entries)) != len(entries):
        raise ValueError("Incomplete or duplicate positions")
    weights = {}
    if manifest.get("repeat"):
        source = folder / REPEATS
        raw = (source / "complete.json").read_bytes()
        if sha256(raw).hexdigest() != manifest["repeat"]:
            raise ValueError("Repeat checksum mismatch")
        if len(json.loads(raw)["checksums"]) >= LABEL_ROUNDS:
            keys, values, _ = read_rounds(source, limit=LABEL_ROUNDS)
            for key, diffs in zip(keys, values, strict=True):
                votes = sum(int(v > 0) - int(v < 0) for v in diffs)
                weights[key["seed"]] = abs(votes) / LABEL_ROUNDS
    for entry in entries:
        if entry["split"] == TRAIN:
            entry["twoPairWeight"] = weights.pop(entry["seed"], None)
    if weights:
        raise ValueError("Repeats outside the training index")

    return entries


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("archive", type=Path)
    arguments(parser)
    parser.add_argument("--by-archetype", action="store_true", help="Group by the acting deck's strategy family")
    parser.add_argument("--rows", action="store_true", help="Print filtered index entries as JSON Lines")
    args = parser.parse_args()
    selected = [r for r in rows(args.archive) if matches(r, args.kind, args.tag)]
    if not selected:
        parser.error("No matching decisions")
    if args.rows:
        for item in selected:
            print(json.dumps(item, ensure_ascii=False))
        return
    groups = archetypes() if args.by_archetype else {}
    field = "archetype" if args.by_archetype else "kind"

    def category(row):
        if groups:
            return groups.get(row["strategy"], row["strategy"])

        return row["kind"]

    categories = {category(r) for r in selected}
    print(field, "total", "train", "validation", "two-pair training", sep="\t")
    for name in [*sorted(categories), TOTAL]:
        examples = [r for r in selected if name == TOTAL or category(r) == name]
        split = Counter(r["split"] for r in examples)
        available = sum(bool(r.get("twoPairWeight")) for r in examples)
        print(name, len(examples), split[TRAIN], split[VALIDATION], available, sep="\t")
    tags = Counter(t for r in selected for t in r["tags"])
    print("tags", json.dumps(dict(sorted(tags.items()))))


if __name__ == "__main__":
    main()
