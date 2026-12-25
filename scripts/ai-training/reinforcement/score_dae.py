"""Score a frozen DAE head on either reference validation or new paired fixtures."""
import argparse
import json
from pathlib import Path

import numpy as np

from parity import TOLERANCE
from optimizer import checksum
from value import SEED
from dae.dataset import archive, load_dataset
from dae.diagnostics import diagnose
from dae.encode import save_json
from dae.opening import build_study, score

RESAMPLES = 20_000
CHUNK = 250
INTERVAL = (.025, .975)


def summarize(estimate, rewards, common, first):
    if not len(estimate) or not np.array_equal(first, np.tile([0, 1], len(first)//2)):
        raise ValueError("Missing or incomplete paired fixtures")
    stats = score(estimate, rewards, common, first)
    residual = rewards-common
    delta = np.square(estimate) - 2 * estimate * residual
    rows = np.arange(len(first))
    changes = np.column_stack([delta.mean(axis=1), delta[rows, first], delta[rows, 1-first],
                               (estimate*residual)[rows, 1-first]])
    paired = changes.reshape(-1, 2, changes.shape[1]).mean(axis=1)
    rng = np.random.default_rng(SEED)
    samples = []
    for start in range(0, RESAMPLES, CHUNK):
        count = min(CHUNK, RESAMPLES-start)
        groups = rng.integers(len(paired), size=(count, len(paired)))
        samples.append(paired[groups].mean(axis=1))
    bounds = np.quantile(np.concatenate(samples), INTERVAL, axis=0).T.tolist()
    intervals = dict(zip(("delta", "first", "second", "secondAlignment"), bounds, strict=True))

    return dict(stats, games=len(first), paired95=intervals, loss=float(np.square(estimate-rewards).mean()))


def measure(cache, index, study, model, confirmation):
    mask = study.confirmation if confirmation else study.validation
    seeds = set(index["seeds"][mask])
    if not seeds or index["train"][mask].any():
        raise ValueError("Missing or contaminated evaluation group")
    games = {}

    def observe(seed, starter, sums, reward):
        key = (seed, starter)
        if key in games:
            raise ValueError("Duplicated game during scoring")
        games[key] = sums, reward

    audit = diagnose(cache, model, seeds, observe)
    order = zip(index["seeds"][mask], index["first"][mask], strict=True)
    collected = [games[key] for key in order]
    estimate, rewards = (np.stack(values) for values in zip(*collected, strict=True))
    common, first = study.common[mask], index["first"][mask]
    all_games = summarize(estimate, rewards, common, first)
    if not abs(all_games["loss"] - audit["loss"]) < TOLERANCE:
        raise ValueError("Inconsistent validation ordering")
    groups = {}
    if confirmation:
        unseen = study.unseen_lists[mask]
        for name, use in (("bothUnseen", unseen), ("other", ~unseen)):
            if use.any():
                groups[name] = summarize(estimate[use], rewards[use], common[use], first[use])

    return dict(model=checksum(model), archive=cache.digest, reference=study.reference,
                confirmation=confirmation, total=all_games, groups=groups, audit=audit)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path)
    parser.add_argument("data", type=Path)
    parser.add_argument("model", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--catalog", type=Path, required=True)
    parser.add_argument("--reference", type=Path, required=True)
    parser.add_argument("--confirmation", action="store_true")
    args = parser.parse_args()
    if args.output.exists():
        parser.error("Use a new report file")
    cache = archive(args.cache)
    _, index, _ = load_dataset(cache, args.data)
    study = build_study(args.catalog, cache.digest, archive(args.reference).digest, index)
    result = measure(cache, index, study, args.model, args.confirmation)
    save_json(args.output, result)
    print(json.dumps(result["total"]))


if __name__ == "__main__":
    main()
