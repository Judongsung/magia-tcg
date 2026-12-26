"""One selection rule for browsing the index and slicing training positions."""
import json
from pathlib import Path

ARCHETYPES = Path(__file__).parent / "balance" / "archetypes.json"
PHASES = ("early", "middle", "late")


def archetypes():
    groups = {}
    for group, members in json.loads(ARCHETYPES.read_bytes()).items():
        for strategy in members:
            if strategy in groups:
                raise ValueError(f"Duplicate strategy in archetypes: {strategy}")
            groups[strategy] = group

    return groups


def arguments(parser):
    parser.add_argument("--kind", action="append", default=[], help="Match any of these decision types")
    parser.add_argument("--tag", action="append", default=[], help="Require every specified tag")


def matches(row, kinds, tags):
    if not kinds and not tags:
        return True
    if not row.get("kind") or not isinstance(row.get("tags"), list):
        raise ValueError("Filtering requires an encoded preference archive with decision types")

    return (not kinds or row["kind"] in kinds) and all(tag in row["tags"] for tag in tags)
