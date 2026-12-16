"""Fit a turn-boundary value head and score branches held out by game seed."""

import json
from pathlib import Path

from train import DEFAULT_EPOCHS, export_model
from network import ModelSpec, fit, metrics, predict_logits, sigmoid
from samples import Samples, CLIP, TRAIN, VALIDATION, TEST, fit_scaler, normalize

import numpy as np

VALUE = ModelSpec("next-turn", (32,), 0.003)
VALUE_VERSION = 1
SPLITS = (TRAIN, VALIDATION, TEST)
REWARDS = (-1, 0, 1)
SCORE_BATCH = 32


def compact_game(line):
    # Expanded logs contain hundreds of thousands of next-turn vectors.
    game = json.loads(line)
    for branch in game["branches"]:
        for world in branch["outcomes"]:
            for i, value in enumerate(world):
                if isinstance(value, list):
                    world[i] = np.asarray(value, dtype=np.float32)
    return game


def read_games(directory: Path, meta):
    expected = {(row["seed"], seat): row for row in meta["schedule"] for seat in (0, 1)}
    seeds = {key[0] for key in expected}
    if len(seeds) != len(meta["schedule"]) or len(expected) != meta["games"]:
        raise ValueError("Duplicated self-play seed or game count mismatch")
    data = {}
    for split in SPLITS:
        with (directory / (split + ".jsonl")).open(encoding="utf-8") as stream:
            games = [compact_game(line) for line in stream]
        for game in games:
            row = expected.pop((game["seed"], game["startingPlayer"]), None)
            if (not row or row["split"] != split or game["split"] != split or game["deckIds"] != row["deckIds"]
                    or not game["samples"] or game["winner"] not in (0, 1, None)):
                raise ValueError("Unexpected self-play record")
            for sample in game["samples"]:
                outcome = 0 if game["winner"] is None else (1 if game["winner"] == sample["owner"] else -1)
                if sample["reward"] != outcome or len(sample["features"]) != len(meta["columns"]):
                    raise ValueError("Turn value label or feature width mismatch")
            for branch in game["branches"]:
                worlds = branch["seeds"]
                indices = branch["indices"]
                if (len(worlds) != meta["settings"]["worlds"] or len(worlds) != len(set(worlds))
                        or seeds.intersection(worlds) or len(branch["outcomes"]) != len(worlds)
                        or not 2 <= len(indices) <= meta["settings"]["candidates"] or len(set(indices)) != len(indices)
                        or any(len(outcomes) != len(indices) for outcomes in branch["outcomes"])):
                    raise ValueError("Invalid paired next-turn outcomes")
                seeds.update(worlds)
        data[split] = games
    if expected:
        raise ValueError("Missing self-play games")
    return data


def samples(games):
    rows = [row for game in games for row in game["samples"]]
    weights = np.array([1 / len(game["samples"]) for game in games for _ in game["samples"]], dtype=np.float32)
    x = np.asarray([row["features"] for row in rows], dtype=np.float32)
    if not np.isfinite(x).all():
        raise ValueError("Non-finite value feature")
    y = np.asarray([(row["reward"] + 1) / 2 for row in rows], dtype=np.float32)

    return Samples(x, y, weights / weights.mean(), np.array([row["turn"] for row in rows]),
                   {game["seed"] for game in games}, "")


def value_fit(games, validation):
    training, valid = samples(games), samples(validation)
    if training.seeds & valid.seeds:
        raise ValueError("Shared value training and validation games")
    scaler = fit_scaler(training)
    for batch in (training, valid):
        normalize(batch, *scaler)
    params, epoch, _ = fit(training, valid, VALUE, DEFAULT_EPOCHS)
    return params, scaler, epoch


def score_branches(games, params, scaler, prefix=None):
    branches = [branch for game in games for branch in game["branches"]]
    if prefix is None:
        score_batch(branches, params, scaler)
        return

    # Preserve the original matrix shape and reduction precision for the recorded
    # moves. Appending a terminal reward can otherwise promote a whole row to float64.
    recorded = [{"outcomes": [world[:prefix] for world in b["outcomes"]]} for b in branches]
    score_batch(recorded, params, scaler)
    for start in range(0, len(branches), SCORE_BATCH):
        batch = branches[start:start + SCORE_BATCH]
        extra = [{"outcomes": [world[prefix:] for world in b["outcomes"]]} for b in batch]
        score_batch(extra, params, scaler)
        for i, (branch, tail) in enumerate(zip(batch, extra)):
            branch["q"] = np.concatenate((recorded[start + i]["q"], tail["q"]))


def score_batch(branches, params, scaler):
    vector = (list, np.ndarray)
    leaves = [value for branch in branches for world in branch["outcomes"] for value in world if isinstance(value, vector)]
    predictions = iter(())
    if leaves:
        x = np.asarray(leaves, dtype=np.float32)
        mean, inverse = scaler
        if x.shape[1] != len(mean) or not np.isfinite(x).all():
            raise ValueError("Malformed rollout features")
        logits = predict_logits(params, np.clip((x - mean) * inverse, -CLIP, CLIP))
        predictions = iter(2 * sigmoid(logits) - 1)
    for branch in branches:
        scores = []
        for world in branch["outcomes"]:
            if any(v not in REWARDS for v in world if not isinstance(v, vector)):
                raise ValueError("Invalid terminal reward")
            scores.append([next(predictions) if isinstance(v, vector) else v for v in world])
        branch["q"] = np.mean(scores, axis=0)
    if next(predictions, None) is not None:
        raise ValueError("Unused value estimates")


def add_values(directory, meta, data):
    # Both opening seats of a seed stay together. A training branch never gets
    # its own final outcome back through the fitted critic.
    train = data[TRAIN]
    prefix = meta["widths"][0] if "widths" in meta else None
    fold = {seed: i % 2 for i, seed in enumerate(sorted({game["seed"] for game in train}))}
    halves = [[g for g in train if fold[g["seed"]] == part] for part in (0, 1)]
    for i in (0, 1):
        params, scaler, _ = value_fit(halves[i], data[VALIDATION])
        score_branches(halves[1 - i], params, scaler, prefix)

    params, scaler, epoch = value_fit(train, data[VALIDATION])
    schema = {"featureVersion": VALUE_VERSION, "columns": meta["columns"]}
    digest = export_model(directory / "value.json", schema, scaler, params, None)
    report = {"epoch": epoch, "sha256": digest}
    for split in (VALIDATION, TEST):
        rows = samples(data[split])
        normalize(rows, *scaler)
        report[split] = metrics(predict_logits(params, rows.x), rows.y, rows.weights)
        score_branches(data[split], params, scaler, prefix)
    return report
