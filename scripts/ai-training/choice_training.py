"""Matched continuations of a human/teacher policy with optional choice preferences."""
import argparse
import hashlib
import json
from collections import Counter
from pathlib import Path

from train_policy import (BEST, BATCH_DECISIONS, REPORT, TRAINING_HEAD, evaluate, export_model, grouped_loss,
                          human_batches, imitation_batch, load, load_human, save_json)
import auxiliary
from network import Adam
from policy_data import parameters, read_model
from pooling import MEAN, context_export, gradients, predict
from refine_policy import RATE, compare, comparison_batch, confirmed
from samples import TRAIN, VALIDATION, TEST
import numpy as np

TIMING = "timing"
TARGETS = "targets"
ARMS = {"a": (), "b": (TIMING,), "c": (TARGETS,), "d": (TIMING, TARGETS)}
TRIAL_SEEDS = 4
EPOCHS = 2
PAIR_WEIGHT = .05
PAIRS_PER_STEP = 4


def read_preferences(path, folder, training):
    # A decision index only has meaning inside the exact sequence of source games.
    labels = []
    with (folder / "train.jsonl").open(encoding="utf-8") as stream:
        for line in stream:
            game = json.loads(line)
            labels.extend((game["hash"], game["seed"], label[3]) for label in game["labels"])
    pools = {TIMING: [], TARGETS: []}
    seen = set()
    with path.open(encoding="utf-8") as stream:
        for line in stream:
            record = json.loads(line)
            d = record["decision"]
            source = (d, record["source"])
            if (not 0 <= d < len(labels) or source in seen or
                    labels[d] != (record["game"], record["seed"], record["step"])):
                raise ValueError("Unknown or repeated training decision")
            seen.add(source)
            ids = record["ids"]
            scores = np.asarray(record["outcomes"], np.float32)
            if (len(set(ids)) != len(ids) or any(not 0 <= i < training.counts[d] for i in ids)
                    or scores.shape not in [(TRIAL_SEEDS * n, len(ids)) for n in (1, 2)]
                    or not np.isin(scores, [0., .5, 1.]).all()):
                raise ValueError("Invalid choice trials")
            valid = confirmed(scores, TRIAL_SEEDS) if len(scores) == 2 * TRIAL_SEEDS else []
            if [[ids[i], ids[j]] for i, j in valid] != record["pairs"]:
                raise ValueError("Unconfirmed choice comparison")
            for key, pool in pools.items():
                if not record.get(key + "Study"):
                    continue
                indices = record[key]
                if len(indices) < 2 or not set(indices).issubset(ids):
                    raise ValueError("Incomplete choice alternatives")
                pairs = []
                for i, j in valid:
                    left, right = ids[i], ids[j]
                    if left not in indices or right not in indices:
                        continue
                    a, b = training.starts[d] + np.array([left, right])
                    if (training.groups[a] == training.groups[b]) != (key == TARGETS):
                        raise ValueError("Choice comparison crosses the wrong source boundary")
                    if np.array_equal(training.x[a], training.x[b]):
                        continue
                    advantage = float(np.mean(scores[:, i] - scores[:, j]))
                    pairs.append((d, left, right, (1 + advantage) / 2, abs(advantage)))
                for decision, a, b, label, weight in pairs:
                    pool.append((decision, a, b, label, weight))
    # A single hand can offer multiple cards with independent selection groups.
    for task, pool in pools.items():
        sizes = Counter(row[0] for row in pool)
        pools[task] = [(d, a, b, label, weight / sizes[d]) for d, a, b, label, weight in pool]
    return pools


def sample_pairs(pools, tasks, generators):
    # The combined arm splits a fixed budget between both questions.
    sample = []
    for task in tasks:
        rows = pools[task]
        if not rows:
            raise ValueError("No usable comparisons for " + task)
        weights = np.asarray([row[4] for row in rows])
        ids = generators[task].choice(len(rows), PAIRS_PER_STEP // len(tasks), p=weights / weights.sum())
        sample.extend(rows[i] for i in ids)
    return np.array([edge[:3] for edge in sample]), np.array([edge[3] for edge in sample], np.float32)


def step(params, optimizer, batch, extra, data, scaler, changes, head, head_optimizer, pairs):
    x, counts, starts, correct, groups, weights = imitation_batch(data, batch, scaler, extra)
    n = len(x)
    if pairs is not None:
        edges, labels = pairs
        # Score the full context of each extra decision, then gather its two actions.
        context, sizes, _, sources, positions = comparison_batch(data, scaler, edges)
        x = np.vstack((x, context))
        groups = np.r_[groups, sources]
        lengths = np.r_[counts, sizes]
    else:
        lengths = counts
    cache, logits = predict(params, x, lengths, np.cumsum(lengths) - lengths, groups, MEAN)
    _, delta = grouped_loss(logits[:n], counts, starts, correct)
    derivative = np.zeros_like(logits)
    derivative[:n] = delta * np.repeat(weights, counts)
    if pairs is not None:
        indices = n + positions
        _, paired = compare(logits[indices], labels, np.full(len(labels), 1 / len(labels), np.float32))
        np.add.at(derivative, indices, PAIR_WEIGHT * paired[:, 0])
    sample = changes.batch(batch, starts[:len(batch)])
    _, upstream, dw = auxiliary.auxiliary_loss(cache[2], head, sample, data.weights[batch])
    head_optimizer.update([head], [auxiliary.WEIGHT * dw])
    grad = gradients(params, cache, derivative[:, None], MEAN, hidden_delta=auxiliary.WEIGHT * upstream)
    optimizer.update(params, grad)


def run_study(base, trials, output):
    base, trials, output = map(Path, (base, trials, output))
    report = json.loads((base / REPORT).read_text(encoding="utf-8"))
    model, digest = read_model(base / (BEST + ".json"), report["models"][BEST]["sha256"])
    if model["context"]["method"] != MEAN or report["auxiliary"]["mode"] != auxiliary.TURN:
        raise ValueError("Expected a mean-pooled policy with turn prediction")
    folder = Path(report["dataset"])
    manifest = json.loads((folder / "manifest.json").read_text(encoding="utf-8"))
    seed = report["seed"]
    study = dict(dataHashes={}, seed=seed, base=digest, epochs=EPOCHS, pairWeight=PAIR_WEIGHT, rate=RATE,
                 trials=hashlib.sha256(trials.read_bytes()).hexdigest(), arms={})
    seen, games = set(), set()
    data, validation, test = [load(folder, manifest, split, seen, games, study) for split in (TRAIN, VALIDATION, TEST)]
    if study["dataHashes"] != report["dataHashes"]:
        raise ValueError("Teacher data changed")
    scaler = tuple(np.asarray(model[k], np.float32) for k in ("mean", "inverseStd"))
    changes = auxiliary.load_transitions(folder, TRAIN, manifest["transitions"], data, auxiliary.TURN, seed)
    pools = read_preferences(trials, folder, data)
    study["comparisons"] = {k: dict(pairs=len(v), decisions=len({row[0] for row in v})) for k, v in pools.items()}
    steps = (len(data.counts) + BATCH_DECISIONS - 1) // BATCH_DECISIONS
    output.mkdir(parents=True)
    for arm, tasks in ARMS.items():
        params = parameters(model)
        head = np.load(base / TRAINING_HEAD, allow_pickle=False)
        rng = np.random.default_rng(seed + 10)
        generators = {k: np.random.default_rng(seed + 20 + i) for i, k in enumerate(pools)}
        optimizer = Adam(params, RATE)
        head_optimizer = Adam([head], RATE)
        share = report["human"]["share"]
        recordings = load_human(Path(report["human"]["dataset"]), manifest, share, seen.copy(), games.copy(), study)
        human = human_batches(recordings, share, seed + 10, steps)
        for _ in range(EPOCHS):
            order = rng.permutation(len(data.counts))
            for pos in range(0, len(order), BATCH_DECISIONS):
                batch = order[pos:pos + BATCH_DECISIONS]
                extra = next(human)
                if study["human"]["dataHashes"] != report["human"]["dataHashes"]:
                    raise ValueError("Human data changed")
                pairs = sample_pairs(pools, tasks, generators) if tasks else None
                step(params, optimizer, batch, extra, data, scaler, changes, head, head_optimizer, pairs)
        valid = evaluate(params, validation, scaler, MEAN)
        if not np.isfinite(valid["loss"]):
            raise FloatingPointError("Non-finite choice policy")
        dense, context = context_export(params, MEAN)
        checksum = export_model(output / (arm + ".json"), model, scaler, dense, None, output_activation="linear", context=context)
        study["arms"][arm] = dict(validation=valid, test=evaluate(params, test, scaler, MEAN), sha256=checksum)
        print(seed, arm, valid["loss"], flush=True)
    save_json(output / REPORT, study)
    return study


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("base", type=Path, help="Policy directory trained with --human --auxiliary turn --save-head")
    parser.add_argument("trials", type=Path, help="Confirmed choice trial JSONL")
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    run_study(args.base, args.trials, args.output)
