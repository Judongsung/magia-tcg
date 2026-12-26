"""Allocate the same blind archetype × phase × start budgets to all selectors."""
from collections import Counter
from io import BytesIO
import json

import numpy as np

from preference.filters import archetypes
from preference.positions import MANIFEST, read
from select_uniform import groups, quota_limits, select

STRATA = ("arch", "phase", "start")
HEADS = ("A", "B", "C", "D")
METHODS = ("random", "gap", "dae", "ensemble")
INDEX = "games.npz"
SEED = 62031
DEFAULT_BUDGET = 120


def verify_training(rows, heads, folders):
    """Check only the training index, not the multi-GB encoded matrices."""
    seeds = {r["seed"] for r in rows}
    if len(seeds) != len(rows):
        raise ValueError("Repeated decision seed")
    archives = {h["archive"] for h in heads.values()}
    indices = {}
    for folder in folders:
        meta = json.loads((folder / MANIFEST).read_bytes())
        key = meta["archive"]
        if key not in archives or key in indices:
            raise ValueError("Unexpected DAE input archive")
        with np.load(BytesIO(read(folder / INDEX, meta["index"]))) as index:
            train = index["train"]
            if train.dtype != np.bool_ or train.ndim != 1 or train.shape != index["seeds"].shape or not train.any():
                raise ValueError("Invalid DAE training split")
            if seeds.intersection(index["seeds"].tolist()):
                raise ValueError("DAE training or validation seeds overlap screening")
            if any(h["games"] != train.sum() for h in heads.values() if h["archive"] == key):
                raise ValueError("Training count differs from head report")
            indices[key] = dict(hash=meta["index"], games=int(train.sum()), validation=int((~train).sum()))
    if indices.keys() != archives:
        raise ValueError("Missing DAE training index")

    return indices


def quota_key(row):
    return tuple(row[key] for key in STRATA)


def allocation(rows, budget, fixed):
    # Only IDs and strata enter the allocation. Never re-solve an integer program during audit.
    blind = [{key: r[key] for key in ("id", "seed", "split", *STRATA)} for r in rows]
    if fixed is None:
        return Counter(map(quota_key, select(blind, budget, stratify_starts=True)))
    quotas = Counter({tuple(key): count for *key, count in fixed})
    buckets = groups(blind, STRATA)
    if (len(quotas) != len(fixed) or sum(quotas.values()) != budget
            or any(type(n) is not int or not 0 < n <= len(buckets[key]) for key, n in quotas.items())):
        raise ValueError("Invalid frozen quotas")
    chosen = {i for key, n in quotas.items() for i in buckets[key][:n]}
    for key, ids, low, high in quota_limits(blind, budget, stratify_starts=True):
        if not low <= len(chosen.intersection(ids)) <= high:
            raise ValueError(f"Unbalanced frozen quota for {key}")

    return quotas


def selections(rows, budget=DEFAULT_BUDGET, seed=SEED, fixed=None):
    from scipy.stats import rankdata

    rows = sorted(rows, key=lambda r: r["id"])
    families = archetypes()
    if any(r["arch"] != families.get(r["strategy"], r["strategy"]) for r in rows):
        raise ValueError("Archetype differs from strategy")
    if len({r["seed"] for r in rows}) != len(rows):
        raise ValueError("Expected one pair per game seed")
    quotas = allocation(rows, budget, fixed)
    delta = np.array([r["deltas"] for r in rows])
    gaps = np.array([r["gap"] for r in rows])
    if (delta.shape != (len(rows), len(HEADS)) or not np.isfinite(delta).all()
            or not np.isfinite(gaps).all() or (gaps < 0).any()):
        raise ValueError("Invalid policy or DAE differences")
    # Require agreement first. Rank averaging breaks ties without privileging a large head scale.
    votes = (delta > 0).sum(axis=1)
    ranks = rankdata(delta, axis=0).mean(axis=1)
    random = np.random.default_rng(seed).permutation(len(rows))
    keys = (lambda i: random[i], lambda i: gaps[i], lambda i: -delta[i, 0],
            lambda i: (-votes[i], -ranks[i]))
    buckets = groups(rows, STRATA)
    picked = {}
    for name, key in zip(METHODS, keys, strict=True):
        picked[name] = [rows[i]["id"] for cell, indices in buckets.items()
                        for i in sorted(indices, key=key)[:quotas[cell]]]

    return picked, quotas
