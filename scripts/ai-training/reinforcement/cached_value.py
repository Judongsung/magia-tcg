"""Train and compare critics from audited, keyed self-play features."""

import argparse
from collections import Counter
import json
from pathlib import Path

import numpy as np

from parity import TOLERANCE, gpu
from optimizer import checksum
from value_cache import FEATURES, LAYOUT, KEY_FIELDS
from value_data import VALUE_PHASE, Samples, SPLITS, TEST, TRAIN, targets, validate_match
from value import fit_critic

EPOCHS = 5
DROPOUTS = (0., .2)
MATCHES = "matches.jsonl"
COMPLETE = "complete.json"
SCHEDULE = "schedule.json"
LOW_HEALTH = 6


def read(file):
    return json.loads(file.read_bytes())


def cached_games(folder, plan, digest, offset):
    block = folder / f"batch-{offset}"
    info = read(block / COMPLETE)
    if (info["offset"] != offset or info["plan"] != digest or info["count"] < 2 or info["count"] % 2 or
            any(info["files"][key] != checksum(block / key) for key in (FEATURES, LAYOUT, MATCHES))):
        raise ValueError(f"Corrupt or misaligned batch {offset}")
    layout = read(block / LAYOUT)
    stats = info["stats"]
    if (not layout["maxError"] < TOLERANCE or not stats["boundary"]["maxError"] < TOLERANCE or
            layout["shape"][0] != stats["decisions"] or not layout["checked"] or
            (offset == 0 and (layout["checked"] != stats["decisions"] or info["unknown"]))):
        raise ValueError("Unverified feature batch")
    data = np.fromfile(block / FEATURES, dtype="<f4").reshape(layout["shape"])
    keys = data[:, :len(KEY_FIELDS)]
    if not np.isfinite(data).all() or not np.array_equal(keys, keys.astype(np.int64)):
        raise ValueError("Invalid feature data")
    lookup = {tuple(k): i for i, k in enumerate(keys.astype(np.int64))}
    if len(lookup) != len(data):
        raise ValueError("Duplicate feature keys")
    with (block / MATCHES).open(encoding="utf8") as stream:
        for i, line in zip(range(offset, offset + info["count"]), stream, strict=True):
            game = json.loads(line)
            fixture = plan["fixtures"][i // 2]
            validate_match(game["match"], i, fixture, plan["roster"])
            rows = game["decisions"]
            if not rows or len(rows) != len(game["states"]):
                raise ValueError("Missing decision metadata")
            order = [lookup.pop((i + 1, row["step"], row["owner"])) for row in rows]
            outcomes, weights = targets(rows, game["match"]["result"]["winner"])
            yield game, data[order, len(KEY_FIELDS):], outcomes, weights
    if lookup:
        raise ValueError("Orphan feature rows")


def validate_extension(folder, original, extra):
    if any(original[k] != extra[k] for k in ("policy", "catalog", "temperature", "phase")):
        raise ValueError("Extension must use the same policy, catalog and temperature")
    if extra["exclusions"] != checksum(folder / "reserved.json"):
        raise ValueError("Extension did not reserve the original schedule")
    seeds = {f["seed"] for f in original["fixtures"]}
    if any(f["split"] != TRAIN or f["seed"] in seeds for f in extra["fixtures"]):
        raise ValueError("Extension must contain only new training seeds")


def read_collection(folder, plan, groups, required):
    digest = checksum(folder / SCHEDULE)
    if plan["policy"] != checksum(folder / "policy.json") or plan["phase"] != VALUE_PHASE:
        raise ValueError("Expected frozen value collection")
    specs = plan["fixtures"]
    if len({row["seed"] for row in specs}) != len(specs):
        raise ValueError("Duplicate self-play seed")
    if {f["split"] for f in specs} != set(required):
        raise ValueError("Unexpected collection splits")
    lengths = Counter(f["split"] for f in specs)
    if any(lengths[k] * 2 != sum(plan["counts"][k].values()) for k in SPLITS):
        raise ValueError("Inconsistent scheduled game counts")
    details, blocks = [], {}
    unknown = Counter()
    offset = unknown_games = 0
    while offset < len(specs) * 2:
        blocks[str(offset)] = checksum(folder / f"batch-{offset}" / COMPLETE)
        for game, x, outcomes, weights in cached_games(folder, plan, digest, offset):
            fixture = specs[offset // 2]
            rows = game["decisions"]
            groups[fixture["split"]].append((x, outcomes, weights, np.full(len(rows), fixture["seed"]),
                                              np.array([r["turn"] for r in rows])))
            unknown.update(game["unknown"])
            unknown_games += bool(game["unknown"])
            if fixture["split"] == TEST:
                for row, state in zip(rows, game["states"], strict=True):
                    details.append((row["owner"] == game["match"]["startingPlayer"], fixture["tier"],
                                    state["deck"] == 0 and state["health"] <= LOW_HEALTH, bool(game["unknown"])))
            offset += 1
    evidence = dict(actor=plan["policy"], temperature=plan["temperature"], games=offset,
                    schedule=digest, batches=blocks, unknownColumns=unknown, unknownGames=unknown_games)

    return evidence, details


def load_cached(folder, extra=None):
    groups = {name: [] for name in SPLITS}
    plan = read(folder / SCHEDULE)
    evidence, details = read_collection(folder, plan, groups, SPLITS)
    if extra is not None:
        extension = read(extra / SCHEDULE)
        validate_extension(folder, plan, extension)
        info, _ = read_collection(extra, extension, groups, (TRAIN,))
        evidence["extension"] = info
        evidence["games"] += info["games"]
        evidence["unknownGames"] += info["unknownGames"]
        evidence["unknownColumns"].update(info["unknownColumns"])
    data = {}
    for name in SPLITS:
        part = groups.pop(name)
        data[name] = Samples(*(np.concatenate(field) for field in zip(*part, strict=True)))
        del part
    first, tiers, risk, unseen = (np.array(col) for col in zip(*details, strict=True))
    masks = dict(first=first, second=~first, emptyLow=risk, unknown=unseen, knownOnly=~unseen)
    masks.update({name: tiers == name for name in sorted(set(tiers))})

    return data, evidence, masks


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("folder", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--extra", type=Path)
    args = parser.parse_args()
    data, evidence, masks = load_cached(args.folder, args.extra)
    device, adapter = gpu.open_device()
    print(adapter, {key: batch.x.shape for key, batch in data.items()}, flush=True)
    fit_critic(args.folder, args.output, data, evidence, device, adapter,
               epochs=EPOCHS, dropouts=DROPOUTS, slices=masks)
