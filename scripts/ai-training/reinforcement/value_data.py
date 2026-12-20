"""Build detached value inputs from both seats of one frozen self-play generation."""

import hashlib
import json
from dataclasses import dataclass, fields

import numpy as np

VALUE_PHASE = "ppo-value"
SAMPLE = "sample"
TRAIN, VALIDATION, TEST = "train", "validation", "test"
SPLITS = (TRAIN, VALIDATION, TEST)


@dataclass
class Samples:
    x: np.ndarray
    returns: np.ndarray
    weights: np.ndarray
    seeds: np.ndarray
    turns: np.ndarray


def targets(decisions, winner):
    """Each game has unit mass, shared equally by seats that made decisions."""
    owners = np.array([row["owner"] for row in decisions])
    if winner not in (None, 0, 1) or not np.isin(owners, [0, 1]).all():
        raise ValueError("Invalid self-play result or owner")
    returns = np.empty(len(owners), np.float32)
    weights = np.empty_like(returns)
    sides = np.unique(owners)
    for side in sides:
        indices = np.flatnonzero(owners == side)
        last = indices[-1]
        outcome = 0 if winner is None else 1 if winner == side else -1
        for i in indices:
            if decisions[i]["terminal"] != (i == last) or decisions[i]["reward"] != (outcome if i == last else 0):
                raise ValueError("Terminal credit mismatch")
        returns[indices] = outcome
        weights[indices] = 1 / (len(sides) * len(indices))

    return returns, weights


def validate_match(match, index, fixture, roster):
    decks = [roster[fixture[side]]["id"] for side in ("a", "b")]
    trial = match["trial"]
    if (match["matchId"] != index + 1 or match["startingPlayer"] != index % 2 or
            match["seed"] != fixture["seed"] or match["deckIds"] != decks or
            trial["phase"] != VALUE_PHASE or trial["variant"] != SAMPLE or
            not trial["directOpponent"] or not trial["directPolicy"] or
            match.get("error") or not match["result"]):
        raise ValueError(f"Invalid self-play game {index + 1}")


def validate_repeat(original, extra, repeat, used):
    """Only training pairs can recur, with a fresh seed and the same parent seats."""
    if extra.get("trainingRepeat") != repeat or any(
            extra[key] != original[key] for key in ("policy", "temperature", "catalog", "excluded")):
        raise ValueError("Mismatched actor, temperature, catalog, exclusions or repeat number")
    roster = original["roster"]
    if extra["roster"][:len(roster)] != roster:
        raise ValueError("Base roster changed")
    training = [row for row in original["fixtures"] if row["split"] == TRAIN]
    for expected, row in zip(training, extra["fixtures"], strict=True):
        if row["split"] != TRAIN or row["seed"] in used:
            raise ValueError("Repeat must contain only training pairs with new seeds")
        parents = [expected["a"], expected["b"]]
        seats = [row["a"], row["b"]]
        if extra.get("paired"):
            changed = [(p, i) for p, i in zip(parents, seats) if p != i]
            if row.get("parents") != parents or len(changed) != 1:
                raise ValueError("Expected one variant of the original training pair")
            parent, replacement = changed[0]
            if not len(roster) <= replacement < len(extra["roster"]):
                raise ValueError("Invalid variant index")
            deck = extra["roster"][replacement]
            if (deck["strategyId"] != (roster[parent].get("strategyId") or roster[parent]["id"]) or
                    deck["heroId"] != roster[parent]["heroId"]):
                raise ValueError("Variant parent mismatch")
        elif seats != parents:
            raise ValueError("Changed training matchup")
        used.add(row["seed"])


def extract_block(folder, device):
    from parity import FrozenPolicy, TOLERANCE, checked_policy, gpu, output_errors

    manifest, complete, policy = checked_policy(folder)
    if manifest["phase"] != VALUE_PHASE:
        raise ValueError("Only fresh value self-play is eligible")
    audit = json.loads((folder / "audit.json").read_bytes())
    if audit["sha256"] != complete["sha256"] or audit["summary"]["games"] != complete["matches"]:
        raise ValueError("Self-play replay audit does not match the recorded games")
    network = FrozenPolicy(policy, device)
    fixtures = manifest["fixtures"]
    seeds, pairs = set(manifest["excluded"]), set()
    for fixture in fixtures:
        pair = tuple(sorted((fixture["a"], fixture["b"])))
        if pair[0] == pair[1] or pair in pairs or fixture["seed"] in seeds or fixture["split"] not in SPLITS:
            raise ValueError("Repeated matchup, reserved seed or invalid split")
        seeds.add(fixture["seed"])
        pairs.add(pair)

    groups = {name: [] for name in SPLITS}
    max_error = np.zeros(2)
    games = 0
    with (folder / "games.jsonl").open(encoding="utf-8") as stream:
        for index, line in enumerate(stream):
            game = json.loads(line)
            match, rows = game["match"], game["decisions"]
            fixture = fixtures[index // 2]
            validate_match(match, index, fixture, manifest["roster"])
            games += 1
            if not rows:
                continue
            returns, weights = targets(rows, match["result"]["winner"])
            features = []
            for offset in range(0, len(rows), gpu.MICRO_BATCH):
                batch = rows[offset:offset + gpu.MICRO_BATCH]
                logits, context, zones = network.evaluate(batch)
                errors = output_errors(batch, logits, manifest["temperature"])
                if not np.all(np.asarray(errors) < TOLERANCE):
                    raise ValueError(f"Rollout parity failed for game {index + 1}, offset {offset}: {errors}")
                max_error = np.maximum(max_error, np.max(errors, axis=0))
                features.append(np.column_stack((context, zones)))
            groups[fixture["split"]].append((np.vstack(features), returns, weights,
                                             np.full(len(rows), match["seed"]), [r["turn"] for r in rows]))
            if games % 32 == 0:
                print("Encoded", games, "/", complete["matches"], flush=True)

    required = (TEST,) if manifest.get("holdout") else (TRAIN,) if manifest.get("trainingRepeat") else SPLITS
    if games != complete["matches"] or games != len(fixtures) * 2 or any(not groups[k] for k in required):
        raise ValueError("Incomplete rollout or empty split")
    data = {name: Samples(*(np.concatenate(field) for field in zip(*rows, strict=True)))
            for name, rows in groups.items() if rows}
    evidence = dict(actor=manifest["policy"], temperature=manifest["temperature"], games=games,
                    schedule=hashlib.sha256((folder / "schedule.json").read_bytes()).hexdigest(),
                    trajectories=complete["sha256"], maxLogitError=max_error[0], maxLogProbabilityError=max_error[1])

    return manifest, data, evidence


def combine(blocks):
    original = blocks[0][0]
    if original.get("trainingRepeat") or original.get("holdout") or set(blocks[0][1]) != set(SPLITS):
        raise ValueError("The first collection must contain the original evaluation splits")
    used = set(original["excluded"]) | {f["seed"] for f in original["fixtures"]}
    for i, (extra, data, _) in enumerate(blocks[1:], 1):
        validate_repeat(original, extra, i, used)
        if set(data) != {TRAIN}:
            raise ValueError("Unexpected evaluation data in training repeat")

    # Normalization mutates x. Give each comparison an independent raw copy.
    merged = {}
    for name in SPLITS:
        parts = [data[name] for _, data, _ in blocks if name in data]
        merged[name] = Samples(*(np.concatenate([getattr(part, f.name) for part in parts]) for f in fields(Samples)))
    evidence = blocks[0][2].copy()
    if len(blocks) > 1:
        evidence["collections"] = [entry for _, _, entry in blocks]
        evidence["games"] = sum(entry["games"] for entry in evidence["collections"])
        for key in ("maxLogitError", "maxLogProbabilityError"):
            evidence[key] = max(entry[key] for entry in evidence["collections"])

    return merged, evidence
