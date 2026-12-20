"""Refit the E9 value head on completed PPO generations and compare on unused pairs."""

import argparse
import json
from collections import Counter
from pathlib import Path

import numpy as np

from actor_data import PHASE, check_encoder, encode_batch, sha, validate_game
from parity import FrozenPolicy, TOLERANCE, checked_policy, gpu, output_errors, policy_layers
from value import fit_critic, metrics
from value_data import Samples, SPLITS, TRAIN, VALIDATION, TEST, targets
from network import forward, sigmoid

EARLY_END, MIDDLE_END = 10, 20


def read(folder, name):
    return json.loads((folder / name).read_bytes())


def check_split(fixtures, evaluation, seeds, splits):
    for row in fixtures:
        split = row["split"]
        pair = tuple(sorted((row["a"], row["b"])))
        if split not in ((VALIDATION, TEST) if evaluation else (TRAIN,)):
            raise ValueError("Unexpected critic split")
        if row["seed"] in seeds or pair[0] == pair[1] or splits.setdefault(pair, split) != split:
            raise ValueError("Reserved/reused seed or overlapping critic matchups")
        seeds.add(row["seed"])


def extract(folder, base, fixed, device, generation, expected_actor, evaluation, seeds, splits, groups):
    plan, complete, policy = checked_policy(folder)
    audit = read(folder, "audit.json")
    if (plan["phase"] != PHASE or plan["generation"] != generation or plan["policy"] != expected_actor or
            any(plan[k] != base[k] for k in ("catalog", "temperature", "roster", "excluded", "search")) or
            plan["reference"] != base["policy"] or sha(folder / "reference.json") != base["policy"] or
            sha(folder / "prior.json") != plan["prior"] or complete["matches"] != 2 * len(plan["fixtures"]) or
            audit["sha256"] != complete["sha256"] or audit["schedule"] != sha(folder / "schedule.json")):
        raise ValueError(f"Invalid PPO collection at {folder}")
    check_split(plan["fixtures"], evaluation, seeds, splits)
    check_encoder(policy, fixed)
    actor = FrozenPolicy(policy, device)
    reference = policy_layers(fixed, device)
    errors = np.zeros(2)
    counts = Counter()
    decisions = 0
    with (folder / "games.jsonl").open(encoding="utf-8") as stream:
        for i, line in enumerate(stream):
            game = json.loads(line)
            match, rows = game["match"], game["decisions"]
            validate_game(plan, i, match, rows)
            fixture = plan["fixtures"][i // 2]
            if not rows:
                raise ValueError(f"Game {i + 1} has no decisions")
            returns, weights = targets(rows, match["result"]["winner"])
            inputs = []
            for start in range(0, len(rows), gpu.MICRO_BATCH):
                batch = rows[start:start + gpu.MICRO_BATCH]
                logits, features, *_ = encode_batch(actor, reference, batch)
                diff = output_errors(batch, logits, plan["temperature"])
                errors = np.maximum(errors, np.max(diff, axis=0))
                inputs.append(features)
            groups[fixture["split"]].append((np.vstack(inputs), returns, weights, np.full(len(rows), match["seed"]),
                                             [r["turn"] for r in rows], [fixture["opponent"]] * len(rows)))
            counts[fixture["opponent"]] += 1
            decisions += len(rows)
            if (i + 1) % 64 == 0:
                print(folder.name, i + 1, decisions, flush=True)
    if (counts.total() != complete["matches"] or decisions != audit["summary"]["count"]
            or not np.all(errors < TOLERANCE)):
        raise ValueError(f"Incomplete or inconsistent batch at {folder}: {errors}")

    return dict(generation=generation, evaluation=evaluation, games=counts.total(), opponents=counts,
                decisions=decisions, actor=expected_actor, schedule=audit["schedule"],
                trajectories=complete["sha256"], maxError=errors.tolist())


def predict(path, x):
    with np.load(path) as saved:
        params = [saved[k] for k in ("w1", "b1", "w2", "b2")]
        scaled = np.clip((x - saved["mean"]) * saved["inverse"], -saved["clip"], saved["clip"])

        return forward(params, scaled)[1]


def compare(batch, opponents, logits):
    turns = batch.turns
    masks = dict(all=np.ones(len(turns), bool), early=turns <= EARLY_END, late=turns > MIDDLE_END,
                 middle=(turns > EARLY_END) & (turns <= MIDDLE_END))
    masks.update({key: opponents == key for key in np.unique(opponents)})
    scores = {}
    for key, mask in masks.items():
        if not mask.any():
            continue
        y, mass, z = batch.returns[mask], batch.weights[mask], logits[mask]
        prob = sigmoid(z)
        result = metrics(y, mass, z)
        result["accuracy"] = float(np.average(np.where((y == 0) | (z == 0), .5, (z > 0) == (y > 0)), weights=mass))
        result["meanPrediction"] = float(np.average(prob, weights=mass))
        result["meanTarget"] = float(np.average((y + 1) / 2, weights=mass))
        scores[key] = result

    return scores


def run(root, evaluation, baseline, output, first, last, reverse=None):
    base = read(root, "schedule.json")
    old = read(baseline, "report.json")
    model = baseline / "critic.npz"
    if (not 2 <= first <= last or not old["passed"] or old["actor"] != base["policy"] or
            old["critic"] != sha(model) or sha(root / "policy.json") != base["policy"] or
            old["temperature"] != base["temperature"]):
        raise ValueError("Invalid generation range or baseline")
    fixed = read(root, "policy.json")
    device, adapter = gpu.open_device()
    print("Value refit", adapter, flush=True)
    groups = {k: [] for k in SPLITS}
    seeds, splits, collections = set(base["excluded"]), {}, []
    previous = root if first == 2 else root / f"generation-{first - 1}"
    prior = read(previous / ("update-01" if first == 2 else "update"), "actor-report.json")
    for n in range(first, last + 2):
        held = n > last
        folder = evaluation if held else root / f"generation-{n}"
        if (not prior["stable"] or prior["generation"] != n - 1 or
                read(folder, "schedule.json")["prior"] != prior["actor"]):
            raise ValueError("Missing stable checkpoint")
        entry = extract(folder, base, fixed, device, n, prior["sha256"], held, seeds, splits, groups)
        collections.append(entry)
        if not held:
            prior = read(folder / "update", "actor-report.json")
            if (prior["critic"] != old["critic"] or prior["reference"] != base["policy"] or
                    any(prior[k] != entry[k] for k in ("schedule", "trajectories", "actor", "decisions"))):
                raise ValueError("Trajectory does not match the original actor update")

    if reverse:
        first_leg = read(evaluation, "schedule.json")
        second_leg = read(reverse, "schedule.json")
        if first_leg["prior"] != second_leg["prior"]:
            raise ValueError("Reverse test changed the prior policy")
        test_rows = [f for f in first_leg["fixtures"] if f["split"] == TEST]
        for row, back in zip(test_rows, second_leg["fixtures"], strict=True):
            if back != dict(row, seed=back["seed"], owner=1 - row["owner"]):
                raise ValueError("Expected reverse test fixtures")
        collections.append(extract(reverse, base, fixed, device, last + 1, prior["sha256"], True, seeds, splits, groups))

    data, opponents = {}, {}
    for name, rows in groups.items():
        columns = [np.concatenate(field) for field in zip(*rows, strict=True)]
        data[name] = Samples(*columns[:-1])
        opponents[name] = columns[-1]
    evidence = dict(actor=base["policy"], temperature=base["temperature"], collections=collections,
                    previousCritic=old["critic"], checkpoint=prior["sha256"], matchups=Counter(splits.values()),
                    games=sum(c["games"] for c in collections))
    raw = data[TEST].x.copy()
    fit_critic(root, output, data, evidence, device, adapter)
    test = data[TEST]
    before = predict(model, raw)
    after = predict(output / "critic.npz", raw)
    results = {name: compare(test, opponents[TEST], logits) for name, logits in (("before", before), ("after", after))}
    np.savez(output / "comparison.npz", before=before, after=after, returns=test.returns, weights=test.weights,
             seeds=test.seeds, opponents=opponents[TEST], turns=test.turns)
    (output / "comparison.json").write_text(json.dumps(results, indent=2, allow_nan=False), encoding="utf-8")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    for name in ("root", "evaluation", "baseline", "output"):
        parser.add_argument(name, type=Path)
    parser.add_argument("--first", type=int, required=True)
    parser.add_argument("--last", type=int, required=True)
    parser.add_argument("--reverse", type=Path)
    run(**vars(parser.parse_args()))
