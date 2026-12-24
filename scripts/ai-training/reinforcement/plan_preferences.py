"""Allocate a fixed replay budget by missing two-pair training examples."""
import argparse
from collections import Counter, defaultdict
from hashlib import sha256
import json
from pathlib import Path

from list_preferences import rows
from preference.filters import archetypes
from value_data import TRAIN

DEFAULT_MINIMUM = 10
DEFAULT_BUDGET = 256


def allocate(entries, inventory, targets, collisions=(), *, groups=None, group_target=0):
    used = {r["matchId"] for r in entries}
    skipped = {(r["matchId"], r["step"], r["alternative"]) for r in collisions}
    informative = [r for r in entries if r["split"] == TRAIN and r.get("twoPairWeight")]
    available = Counter(r["kind"] for r in informative)
    gaps = {kind: max(0, goal - available[kind]) for kind, goal in targets.items()}
    families = groups or {}

    def family(strategy):
        return families.get(strategy, strategy)

    covered = Counter(family(r["strategy"]) for r in informative) if group_target else Counter()
    assigned = Counter()
    queues = defaultdict(lambda: defaultdict(list))
    for offer in inventory["offers"]:
        kind = offer["kind"]
        if offer["matchId"] in used:
            raise ValueError("Offer overlaps the previous archive")
        if (offer["matchId"], offer["step"], offer["alternative"]) in skipped:
            continue
        if gaps[kind]:
            queues[kind][offer["strategy"]].append(offer)
    for strategies in queues.values():
        for queue in strategies.values():
            queue.sort(key=lambda x: (x["probability"], -x["matchId"], -x["step"]))

    # Produce a deterministic reserve as well. The collector skips comparisons
    # with identical inputs, without inspecting either continuation's outcome.
    attempts, decks = Counter(), Counter()
    picks = []
    while queues:
        kind = min(queues, key=lambda k: ((attempts[k] + 1) / gaps[k], inventory["supply"][k], k))
        strategies = queues[kind]
        for name, queue in list(strategies.items()):
            while queue and queue[-1]["matchId"] in used:
                queue.pop()
            if not queue:
                del strategies[name]
        if not strategies:
            del queues[kind]
            continue
        # This is a separate marginal target across all kinds. Above-target
        # families stay eligible so a scarce type can still be collected.
        def priority(s):
            group = family(s)
            gap = max(1, group_target - covered[group])
            share = (assigned[group] + 1) / gap if group_target else 0

            return share, decks[kind, s], -strategies[s][-1]["probability"], s

        name = min(strategies, key=priority)
        chosen = strategies[name].pop()
        picks.append(chosen)
        used.add(chosen["matchId"])
        assigned[family(name)] += 1
        decks[kind, name] += 1
        attempts[kind] += 1

    return picks, gaps


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("archive", type=Path)
    parser.add_argument("inventory", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--minimum", type=int, default=DEFAULT_MINIMUM)
    parser.add_argument("--archetype-minimum", type=int, default=0)
    parser.add_argument("--target", action="append", default=[], metavar="KIND=COUNT")
    parser.add_argument("--budget", type=int, default=DEFAULT_BUDGET)
    args = parser.parse_args()
    data = args.inventory.read_bytes()
    inventory = json.loads(data)
    manifest = (args.archive / "manifest.json").read_bytes()
    if sha256(manifest).hexdigest() != inventory["archive"]:
        parser.error("Inventory belongs to a different archive")
    entries = rows(args.archive)
    kinds = set(inventory["supply"]) | {r["kind"] for r in entries}
    targets = dict.fromkeys(sorted(kinds), args.minimum)
    for target in args.target:
        name, _, count = target.partition("=")
        if name not in targets or not count.isdecimal():
            parser.error(f"Expected a known kind and a nonnegative target: {target}")
        targets[name] = int(count)
    if args.budget < 1 or min(args.minimum, args.archetype_minimum) < 0:
        parser.error("Expected a positive budget and a nonnegative minimum")
    prior = json.loads(manifest)
    batches = prior.get("history", []) + [prior.get("selection", {})]
    collisions = [case for batch in batches for case in batch.get("collisions", [])]
    groups = archetypes() if args.archetype_minimum else {}
    picks, gaps = allocate(entries, inventory, targets, collisions, groups=groups, group_target=args.archetype_minimum)
    budget = min(args.budget, len(picks))
    if not budget:
        parser.error("No remaining offers for underrepresented types")
    metadata = {key: inventory[key] for key in ("archive", "schedule", "blocks", "minProbability", "supply")}
    plan = dict(**metadata, inventory=sha256(data).hexdigest(), targets=targets, gaps=gaps,
                budget=budget, picks=picks)
    if groups:
        plan["archetypes"] = dict(minimum=args.archetype_minimum, strategies=groups)
        print("archetypes", dict(Counter(groups.get(p["strategy"], p["strategy"]) for p in picks[:budget])))
    with args.output.open("x", encoding="utf8") as output:
        json.dump(plan, output, allow_nan=False)
    print("budget", budget, "reserve", len(picks) - budget)
    print("deficits", gaps)
    print("planned", dict(Counter(p["kind"] for p in picks[:budget])))


if __name__ == "__main__":
    main()
