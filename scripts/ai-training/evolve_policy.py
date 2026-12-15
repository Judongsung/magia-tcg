"""Evolve alternative action proposers on training branches, keeping the encoder frozen."""

import argparse
import tempfile
from pathlib import Path

from train import OUTPUT_ROOT, REPORT, export_model, save_json
from policy_data import parameters, read_branches, read_model
from samples import TRAIN, VALIDATION
from network import forward

import numpy as np

SEED = 143099
POPULATION = 12
GENERATIONS = 5
SURVIVORS = 4
MUTATION_RATE = .25
NOISE = .5
LIMIT = 1.5
DIVERSITY = .25
MIGRANTS = 2


def observations(rows, model, params):
    # Only the actions actually rolled out have observable outcomes. No imputed labels.
    choices = [r for r in rows if r["pairs"]]
    if not choices:
        raise ValueError("No confirmed boards")
    x = np.asarray([f for r in choices for f in r["features"]], dtype=np.float32)
    x -= np.asarray(model["mean"], dtype=np.float32)
    x *= np.asarray(model["inverseStd"], dtype=np.float32)
    np.clip(x, -model["clip"], model["clip"], out=x)
    hidden = forward(params, x)[0][-1]
    starts = np.cumsum([0] + [len(r["features"]) for r in choices[:-1]])
    # Score the actual proposal against repeated pair evidence, averaging within a board.
    reward = []
    for r in choices:
        scores = np.zeros(len(r["features"]))
        points = np.mean(r["outcomes"], axis=0)
        for i, j in r["pairs"]:
            scores[i] += points[i] - points[j]
            scores[j] += points[j] - points[i]
        reward.extend(scores / len(r["pairs"]))
    return hidden, np.asarray(reward), starts


def actions(population, data):
    hidden, reward, starts = data
    counts = np.diff(np.append(starts, len(hidden)))
    score = population @ hidden.T
    maxima = np.repeat(np.maximum.reduceat(score, starts, axis=1), counts, axis=1)
    picks = np.minimum.reduceat(np.where(score == maxima, np.arange(len(hidden)), len(hidden)), starts, axis=1)
    return picks, reward[picks].mean(axis=1)


def select(population, data):
    picks, quality = actions(population, data)
    # The unchanged checkpoint is always the first member.
    selected = [0]
    while len(selected) < SURVIVORS:
        distance = (picks[:, None, :] != picks[selected][None, :, :]).mean(axis=2).min(axis=1)
        rank = quality + DIVERSITY * distance
        rank[distance == 0] = -np.inf
        if not np.isfinite(rank).any():
            break
        selected.append(int(np.argmax(rank)))
    return population[selected]


def stats(population, data):
    picks, quality = actions(population, data)
    counts = np.array([len(set(col)) for col in picks.T])
    return {"boards": len(counts), "meanDistinct": float(np.mean(counts)),
            "disagreement": (picks != picks[0]).mean(axis=1).tolist(), "proxy": quality.tolist()}


def breed(base, train, rng):
    spread = float(np.std(base))
    if spread <= 0:
        raise ValueError("Degenerate output weights")

    def noise(n):
        return rng.normal(0, NOISE * spread, size=(n, len(base))).astype(np.float32)

    def bounded(weights):
        return np.clip(weights, base - LIMIT * spread, base + LIMIT * spread)

    population = np.vstack((base, bounded(base + noise(POPULATION - 1))))
    history = []
    for _ in range(GENERATIONS):
        elite = select(population, train)
        history.append(stats(elite, train))
        count = POPULATION - len(elite) - MIGRANTS
        parents = elite[rng.integers(0, len(elite), (2, count))]
        children = np.where(rng.random((count, len(base))) < .5, *parents)
        children += noise(count) * (rng.random(children.shape) < MUTATION_RATE)
        population = np.vstack((elite, bounded(children), bounded(base + noise(MIGRANTS))))
    return elite, history


def evolve(directory, checkpoint):
    _, behavior, rows = read_branches(directory)
    model, digest = read_model(checkpoint)
    if model.get("context"):
        raise ValueError("Output-layer evolution requires an independent scorer. A subset cannot supply full context.")
    if behavior["columns"] != model["columns"]:
        raise ValueError("Feature schema mismatch")
    params = parameters(model)
    train = observations([r for r in rows if r["split"] == TRAIN], model, params)
    population, history = breed(params[-2][:, 0], train, np.random.default_rng(SEED))
    valid = observations([r for r in rows if r["split"] == VALIDATION], model, params)
    held = stats(population, valid)
    scaler = tuple(np.asarray(model[key], dtype=np.float32) for key in ("mean", "inverseStd"))
    out = Path(tempfile.mkdtemp(prefix="proposals-", dir=OUTPUT_ROOT))
    proposals = []
    for i, weights in enumerate(population[1:], 1):
        params[-2] = weights[:, None]
        name = f"candidate-{i}.json"
        sha = export_model(out / name, model, scaler, params, None, output_activation="linear")
        proposals.append({"file": name, "sha256": sha})
    save_json(out / REPORT, {"source": str(checkpoint), "sha256": digest, "seed": SEED,
                             "branches": str(directory), "train": history, "validation": held, "models": proposals})
    print(out)
    print("Validation", held)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    parser.add_argument("checkpoint", type=Path)
    args = parser.parse_args()
    evolve(args.directory, args.checkpoint)
