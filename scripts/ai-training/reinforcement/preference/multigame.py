"""Join matched continuation labels by position, keeping each game's total mass fixed."""
from collections import Counter
from hashlib import sha256
import json

import numpy as np

from optimizer import checksum
from preference.examples import example, points
from preference.reliability import LABEL_ROUNDS
from value_data import TRAIN, VALIDATION

FORMAT = "multi-preferences-v1"
POSITION_FORMAT = "preference-positions-v1"
IDENTITY = ("id", "seed", "matchId", "step", "turn", "owner", "original", "alternative")
SOURCE = "source.json"
COMPLETE = "complete.json"
MANIFEST = "manifest.json"
INDEX = "index.jsonl"


def read(path, expected):
    data = path.read_bytes()
    if sha256(data).hexdigest() != expected:
        raise ValueError(f"Checksum mismatch for {path}")

    return data


def difference(outcome, owner):
    left, right = outcome["paths"]
    delta = points(right["result"]["winner"], owner) - points(left["result"]["winner"], owner)
    if delta != outcome["points"]:
        raise ValueError("Invalid counterfactual points")

    return delta


def labeled_example(row, label, position):
    if (row["split"] != TRAIN or position["split"] != TRAIN
            or any(row[k] != label[k] or row[k] != position[k] for k in IDENTITY)
            or row["actions"] != position["actions"] or row["randomState"] != label["randomState"]):
        raise ValueError("Mismatched training position")
    owner = row["owner"]
    initial = difference(label, owner)
    repeats = label["repeats"]
    if len(repeats) != (LABEL_ROUNDS if initial else 0):
        raise ValueError("Incomplete two-pair comparison")
    used = set()
    votes = 0
    for trial in repeats:
        for seed in (trial["seeds"]["battle"], trial["seeds"]["policy"]):
            if not 0 < seed < 2**32 or seed == row["randomState"] or seed in used:
                raise ValueError("Repeated or invalid continuation random stream")
            used.add(seed)
        votes += np.sign(difference(trial, owner))
    vote = votes / LABEL_ROUNDS
    if vote != label["vote"]:
        raise ValueError("Invalid comparison vote")

    # The initial comparison screens cases only. Votes are signed relative to
    # the two action indices, even if neither was played in the source match.
    left, right = label["paths"]
    item = example(dict(row, result=left["result"], replay=right, points=initial))
    item.direction *= np.sign(initial) * np.sign(vote)
    item.weight = abs(float(vote))

    return item


def balance(examples):
    train = Counter(r.seed for r in examples if r.split == TRAIN)
    valid = {r.seed for r in examples if r.split == VALIDATION}
    if not train or not valid or None in train or None in valid or not valid.isdisjoint(train):
        raise ValueError("Missing fixture or overlapping validation seed")
    for row in examples:
        if row.split == TRAIN:
            row.mass = 1. / train[row.seed]

    return dict(games=len(train), perGame=dict(sorted(Counter(train.values()).items())))


def merge(dataset, positions, labels, cache):
    examples, meta, prior_digest = dataset
    manifest = json.loads((labels / COMPLETE).read_bytes())
    config = json.loads(read(labels / SOURCE, manifest["digest"]))
    read(cache / SOURCE, manifest["digest"])
    archive = json.loads(read(positions / MANIFEST, config["positions"]))
    if (config["format"] != FORMAT or archive["format"] != POSITION_FORMAT
            or config["prior"] != meta["origin"]["archive"] or "pairLabels" not in meta
            or config["rounds"] != LABEL_ROUNDS or "selection" in meta
            or any(config[k] != meta[k] for k in ("schedule", "catalog", "policy", "temperature", "rawWidth"))):
        raise ValueError("Incompatible baseline or continuation archive")
    seen = {r.case_id for r in examples}
    training = {r.seed for r in examples if r.split == TRAIN}
    if None in seen or len(seen) != len(examples) or len(training) != sum(r.split == TRAIN for r in examples):
        raise ValueError("Expected the original one-decision-per-game archive")

    lines = read(positions / "positions.jsonl", archive["files"]["positions.jsonl"]).splitlines()
    index = read(positions / INDEX, archive["files"][INDEX]).splitlines()
    pending = {}
    all_ids = set()
    for entry, line in zip(index, lines, strict=True):
        info = json.loads(entry)
        key = info["id"]
        if info["split"] != TRAIN or info["seed"] not in training or key in all_ids:
            raise ValueError("Unexpected or duplicate position")
        all_ids.add(key)
        if key not in seen:
            pending[key] = (line, info["recorded"])
    if (len(all_ids) != archive["count"] or len(pending) != config["count"]
            or len(all_ids) - len(pending) != config["reused"]):
        raise ValueError("Inconsistent overlap with prior archive")

    offset = 0
    added = []
    stats = Counter()
    for marker in manifest["markers"]:
        if marker["digest"] != manifest["digest"] or marker["offset"] != offset:
            raise ValueError("Inconsistent multi-game block")
        inputs = read(cache / f"pairs-{offset}.jsonl", marker["inputs"]).splitlines()
        outcomes = read(labels / f"labels-{offset}.jsonl", marker["checksum"]).splitlines()
        if len(inputs) != marker["size"]:
            raise ValueError("Incomplete input block")
        informative = effective = 0
        for features, outcome in zip(inputs, outcomes, strict=True):
            label = json.loads(outcome)
            position = pending.pop(label["id"], None)
            if not position or label["recorded"] != position[1]:
                raise ValueError("Duplicate or unknown comparison")
            item = labeled_example(json.loads(features), label, json.loads(position[0]))
            added.append(item)
            informative += bool(label["points"])
            effective += bool(item.weight)
            stats["reversed"] += label["points"] * label["vote"] < 0
            stats["full"] += item.weight == 1
            stats["half"] += item.weight == .5
        if informative != marker["informative"] or effective != marker["effective"]:
            raise ValueError("Unexpected comparison counts")
        offset += len(inputs)
        stats["informative"] += informative
        stats["effective"] += effective
    if pending or offset != config["count"]:
        raise ValueError("Missing continuation labels")

    combined = examples + added
    details = dict(balance(combined), **stats, added=len(added), reused=config["reused"],
                   prior=prior_digest, positions=config["positions"], labels=checksum(labels / COMPLETE))
    digest = sha256(json.dumps(details, sort_keys=True).encode()).hexdigest()

    return combined, dict(meta, count=len(combined), multiple=details), digest
