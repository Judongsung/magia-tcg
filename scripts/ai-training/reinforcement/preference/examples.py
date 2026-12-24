"""Load complete matched suffixes, keeping the rollout trace outside the model inputs."""
import json
from dataclasses import dataclass

import numpy as np

from optimizer import checksum
from preference.filters import matches
from preference.reliability import LABEL_ROUNDS, read_rounds
from value_data import TRAIN, VALIDATION

VERSION = 1


@dataclass
class Example:
    shared: np.ndarray
    actions: np.ndarray
    logits: np.ndarray
    direction: np.ndarray
    weight: float
    split: str


def points(winner, owner):
    if winner not in (0, 1, None) or owner not in (0, 1):
        raise ValueError("Invalid winner or seat")

    return .5 if winner is None else float(winner == owner)


def example(row, *, collision=False):
    owner = row["owner"]
    delta = (points(row["replay"]["result"]["winner"], owner)
             - points(row["result"]["winner"], owner))
    if delta != row["points"] or row["split"] not in (TRAIN, VALIDATION):
        raise ValueError("Invalid outcome or partition")
    scores = np.asarray(row["scores"], np.float32)
    actions = np.asarray(row["arms"], np.float32)
    shared = np.asarray(row["shared"], np.float32)
    a, b = row["original"], row["alternative"]
    if (scores.ndim != 1 or actions.ndim != 2 or shared.ndim != 1 or len(actions) != len(scores)
            or not 0 <= a < len(scores) or not 0 <= b < len(scores) or a == b
            or np.array_equal(actions[a], actions[b]) != collision
            or not all(np.isfinite(x).all() for x in (scores, actions, shared))):
        raise ValueError("Missing, indistinguishable or nonfinite candidates")
    direction = np.zeros_like(scores)
    direction[b], direction[a] = np.sign(delta), -np.sign(delta)

    return Example(shared, actions, scores, direction, abs(delta), row["split"])


def paired_labels(folder, repeats, metadata):
    path = repeats / "complete.json"
    manifest = json.loads(path.read_bytes())
    identity = manifest["identity"]
    origin = metadata.get("origin")
    if origin and origin.get("repeat") != checksum(path):
        raise ValueError("Repeat manifest does not match archive")
    dataset = origin["collection"] if origin else checksum(folder / "complete.json")
    policy = origin["policy"] if origin else metadata["policy"]
    if identity["dataset"] != dataset or identity["policy"] != policy:
        raise ValueError("Repeats belong to a different collection or policy")
    keys, matrix, _ = read_rounds(repeats, limit=LABEL_ROUNDS)
    # A repeat casts one vote for its preferred move, or zero for a tie.
    # aligned is relative to the original label, which is not itself a vote.
    votes = np.sign(matrix).mean(axis=1)
    labels = {k["seed"]: (k, float(v)) for k, v in zip(keys, votes, strict=True)}
    metadata["pairLabels"] = dict(rounds=LABEL_ROUNDS, checksums=manifest["checksums"][:LABEL_ROUNDS],
                                  cases=len(labels), full=int((abs(votes) == 1).sum()),
                                  half=int((abs(votes) == .5).sum()), tied=int((votes == 0).sum()),
                                  reversed=int((votes < 0).sum()))

    return labels


def relabel(row, item, labels):
    if item.split != TRAIN or not item.weight:
        return
    pair = labels.pop(row["seed"], None)
    if pair is None:
        raise ValueError("Missing repeat for informative training position")
    key, vote = pair
    a, b = row["original"], row["alternative"]
    if (any(key[k] != row[k] for k in ("matchId", "step", "owner", "turn", "tier"))
            or key["actions"] != [row["actions"][a], row["actions"][b]]
            or key["sameSource"] != (row["group"][a] == row["group"][b])
            or key["label"] != np.sign(row["points"])):
        raise ValueError("Repeat does not match the original decision")
    item.direction *= np.sign(vote)
    item.weight = abs(vote)


def load(folder, repeats=None, *, kinds=(), tags=()):
    source = folder / "source.json"
    metadata = json.loads(source.read_bytes())
    report = json.loads((folder / "complete.json").read_bytes())
    if report["digest"] != checksum(source) or metadata["version"] != VERSION:
        raise ValueError("Collection identity mismatch")
    labels = paired_labels(folder, repeats, metadata) if repeats is not None else None
    collisions = set(report.get("collisions", []))
    if collisions and metadata.get("origin", {}).get("policy", metadata["policy"]) == metadata["policy"]:
        raise ValueError("Only a different encoder may declare input collisions")
    seeds = set()
    selected = []
    collided = {TRAIN: 0, VALIDATION: 0}
    for block in report["markers"]:
        offset = len(seeds)
        path = folder / f"pairs-{offset}.jsonl"
        if (block["offset"] != offset or block["digest"] != report["digest"]
                or block["checksum"] != checksum(path)):
            raise ValueError(f"Invalid pair block {offset}")
        with path.open(encoding="utf8") as stream:
            for line in stream:
                row = json.loads(line)
                if row["seed"] in seeds:
                    raise ValueError("Duplicate fixture across examples")
                seeds.add(row["seed"])
                collision = row.get("id") in collisions
                item = example(row, collision=collision)
                if labels is not None:
                    relabel(row, item, labels)
                if collision:
                    collisions.remove(row["id"])
                    collided[item.split] += 1
                    # Preserve validation and the full KL context, but never teach
                    # an ordering that this encoder cannot represent.
                    if item.split == TRAIN:
                        item.weight = 0.
                        item.direction.fill(0.)
                if item.split == VALIDATION or matches(row, kinds, tags):
                    selected.append(item)
        if len(seeds) != offset + block["size"]:
            raise ValueError("Incomplete pair block")
    if len(seeds) != metadata["count"]:
        raise ValueError("Incomplete collection")
    if labels:
        raise ValueError("Unexpected repeats outside informative training positions")
    if collisions:
        raise ValueError("Missing reported collision")
    if "origin" in metadata:
        metadata["origin"]["collisions"] = collided
    if kinds or tags:
        train = [r for r in selected if r.split == TRAIN]
        if not any(r.weight for r in train):
            raise ValueError("No informative training examples for the requested types and tags")
        metadata["selection"] = dict(kinds=sorted(set(kinds)), tags=sorted(set(tags)),
                                     training=len(train), informative=sum(bool(r.weight) for r in train))

    return selected, metadata, report["digest"]
