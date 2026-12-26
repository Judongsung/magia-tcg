"""Balance a full imitation epoch without changing the frozen candidate cache."""
import argparse
from collections import Counter
from hashlib import sha256
import json
from pathlib import Path

import numpy as np

from reinforcement.preference.filters import PHASES, archetypes
from samples import TRAIN

SAMPLING_SEED = 62031
INDEX = "decisions.jsonl"
MANIFEST = "manifest.json"
PLAN = "imitation.npz"
SAMPLED = "sampled"
WEIGHTED = "weighted"
MODES = (SAMPLED, WEIGHTED)


def quotas(total, families, rng):
    """Spread remainders across both axes, even when the grid does not divide the budget."""
    cells = families * len(PHASES)
    if total < cells:
        raise ValueError("Fewer decisions than archetype-stage cells")
    base, extra = divmod(total, cells)
    counts = np.full((families, len(PHASES)), base, dtype=np.int64)
    order = rng.permutation(families)
    phases = rng.permutation(len(PHASES))
    for phase, ids in zip(phases, np.array_split(np.arange(extra), len(PHASES)), strict=True):
        counts[order[ids % families], phase] += 1

    return counts.ravel()


def balance(cells, families, weights, seed=SAMPLING_SEED):
    """Return source-row weights for a fixed order and for a balanced resampled order."""
    cells = np.asarray(cells)
    weights = np.asarray(weights, dtype=np.float64)
    if families < 1 or cells.ndim != 1 or cells.dtype.kind not in "iu" or (cells < 0).any():
        raise ValueError("Expected non-negative integer cell indices")
    if weights.shape != cells.shape or not np.isfinite(weights).all() or (weights <= 0).any():
        raise ValueError("Invalid cell or game weights")
    rng = np.random.default_rng(seed)
    size = len(cells)
    targets = quotas(size, families, rng)
    if cells.max() >= len(targets):
        raise ValueError("Unknown archetype-stage cell")
    counts = np.bincount(cells, minlength=len(targets))
    if not counts.all():
        raise ValueError("Missing or unknown archetype-stage cell")
    # Retain each surviving decision at its original slot. Fill vacancies only
    # from under-represented cells, without repeating a row before its peers.
    slots, additional = [], []
    for cell, goal in enumerate(targets):
        ids = rng.permutation(np.flatnonzero(cells == cell))
        if len(ids) > goal:
            slots.extend(ids[goal:])
        elif len(ids) < goal:
            additional.extend(np.resize(ids, goal - len(ids)))
    remap = np.arange(size)
    remap[slots] = rng.permutation(additional)
    if not np.array_equal(np.bincount(cells[remap]), targets):
        raise ValueError("Incorrect epoch size or cell totals")

    def normalize(mass):
        # Weight by source ID, including repeats when computing the denominator.
        result = (weights * (size / len(targets) / mass)[cells]).astype("<f4")
        if not np.isfinite(result).all():
            raise ValueError("Nonfinite weights")

        return result

    original = np.bincount(cells, weights=weights)
    sampled = np.bincount(cells[remap], weights=weights[remap])

    return remap, normalize(original), normalize(sampled)


def describe(cells, starts, names, weights, order=None):
    if order is not None:
        cells, starts, weights = cells[order], starts[order], weights[order]
    shape = (len(names), len(PHASES))
    counts = np.bincount(cells).reshape(shape)
    mass = np.bincount(cells, weights=weights).reshape(shape)
    uses = np.ones(len(cells), dtype=int) if order is None else np.bincount(order, minlength=len(cells))

    return dict(decisions=len(cells), distinct=int((uses > 0).sum()), maxUses=int(uses.max()),
                secondMass=float(weights[starts].sum(dtype=np.float64) / weights.sum(dtype=np.float64)),
                counts=counts.tolist(), phaseCounts=counts.sum(0).tolist(), cellMass=mass.tolist(),
                phaseShare=(mass.sum(0) / mass.sum()).tolist(), deckShare=(mass.sum(1) / mass.sum()).tolist())


def prepare(inventory):
    """Bind each stratum to the owner who actually chose, including mandatory responses."""
    expected = json.loads((inventory / MANIFEST).read_bytes())
    mapping = archetypes()
    games, family, phase, second = [], [], [], []
    checks = sha256()
    candidates = 0
    with (inventory / INDEX).open("rb") as stream:
        for line in stream:
            checks.update(line)
            game = json.loads(line)
            labels = []
            for row in game["decisions"]:
                seat = game["seats"][row["owner"]]
                name = mapping.get(seat["strategy"], seat["strategy"])
                if seat["arch"] != name:
                    raise ValueError("Changed archetype mapping")
                family.append(name)
                phase.append(PHASES.index(row["phase"]))
                second.append(row["owner"] != game["starter"])
                labels.append([row["step"], row["cnt"], row["choice"]])
                candidates += row["cnt"]
            if not labels:
                raise ValueError("Empty game")
            binding = sha256(np.asarray(labels, dtype="<i8").tobytes()).hexdigest()
            games.append([game["seed"], game["starter"], game["hash"], len(labels), binding])
    if (len(games), len(phase), candidates) != (expected["games"], expected["decisions"], expected["candidates"]):
        raise ValueError("Incomplete training inventory")
    seen = Counter((g[0], g[1]) for g in games)
    if not games or any(n != 1 or start not in (0, 1) or (seed, 1 - start) not in seen
                        for (seed, start), n in seen.items()):
        raise ValueError("Duplicate or missing paired start")
    names = sorted(set(family))
    indices = {name: i for i, name in enumerate(names)}
    cells = np.array([indices[name] * len(PHASES) + stage
                      for name, stage in zip(family, phase, strict=True)], dtype=np.int32)
    counts = np.array([g[3] for g in games])
    weights = np.repeat(len(cells) / len(games) / counts, counts).astype("<f4")
    metadata = dict(split=TRAIN, catalog=expected["catalog"], hashes=expected["hashes"], index=checks.hexdigest(),
                    families=names, phases=PHASES, games=games)

    return metadata, cells, np.asarray(second), weights


def load_plan(folder, hashes, game_weights, mode=SAMPLED):
    """Bind an existing plan to this exact training split before using any row indices."""
    if mode not in MODES:
        raise ValueError("Unknown imitation sampling mode")
    report = json.loads((folder / MANIFEST).read_bytes())
    path = folder / PLAN
    if sha256(path.read_bytes()).hexdigest() != report["sha256"]:
        raise ValueError("Imitation plan checksum mismatch")
    with np.load(path, allow_pickle=False) as arrays:
        meta = json.loads(arrays["meta"].item())
        if meta["split"] != TRAIN or meta["hashes"] != hashes or meta["index"] != report["source"]:
            raise ValueError("Imitation plan belongs to another split or candidate order")
        original = arrays["original"]
        if original.shape != game_weights.shape or not np.allclose(original, game_weights, rtol=1e-6, atol=0):
            raise ValueError("Imitation game weights changed")
        weights, cells = arrays[mode], arrays["cells"]
        order = arrays["remap"] if mode == SAMPLED else np.arange(len(weights))
    if (weights.shape != game_weights.shape or order.shape != weights.shape or cells.shape != weights.shape
            or order.dtype.kind not in "iu" or order.min() < 0 or order.max() >= len(weights)
            or not np.isfinite(weights).all() or weights.min() <= 0):
        raise ValueError("Invalid imitation weights or row indices")
    mass = np.bincount(cells[order], weights=weights[order])
    if (len(mass) != len(meta["families"]) * len(PHASES)
            or not np.allclose(mass, len(order) / len(mass), atol=0, rtol=1e-6)):
        raise ValueError("Unbalanced imitation loss")
    if mode == SAMPLED and np.ptp(np.bincount(cells[order])) > 1:
        raise ValueError("Unbalanced decision counts")

    return order, weights, dict(mode=mode, plan=report["sha256"], seed=report["seed"], **report[mode])


def write_plan(inventory, dest, seed=SAMPLING_SEED):
    meta, cells, starts, weights = prepare(inventory)
    names = meta["families"]
    remap, weighted, sampled = balance(cells, len(names), weights, seed)
    reports = dict(original=describe(cells, starts, names, weights),
                   weighted=describe(cells, starts, names, weighted),
                   sampled=describe(cells, starts, names, sampled, remap))
    dest.mkdir(parents=True)
    path = dest / PLAN
    np.savez_compressed(path, meta=json.dumps(meta, ensure_ascii=False), cells=cells, second=starts,
                        original=weights, weighted=weighted, sampled=sampled, remap=remap)
    report = dict(source=meta["index"], sha256=sha256(path.read_bytes()).hexdigest(), seed=seed,
                  phases=PHASES, families=names, **reports)
    (dest / MANIFEST).write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf8")

    return reports


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("inventory", type=Path)
    parser.add_argument("dest", type=Path)
    parser.add_argument("--seed", type=int, default=SAMPLING_SEED)
    args = parser.parse_args()
    for key, values in write_plan(args.inventory, args.dest, args.seed).items():
        print(key, values["phaseCounts"], values["phaseShare"], values["distinct"], values["maxUses"])
