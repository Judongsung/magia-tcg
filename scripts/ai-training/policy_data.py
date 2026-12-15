"""Validate paired experiments against their original policy decision groups."""

import hashlib
import json
from pathlib import Path

from train_policy import POLICY_VERSION
from samples import TRAIN, VALIDATION

import numpy as np


def read_model(path, expected=None):
    raw = Path(path).read_bytes()
    digest = hashlib.sha256(raw).hexdigest()
    if expected and digest != expected:
        raise ValueError("Checkpoint hash mismatch")
    model = json.loads(raw)
    if model["featureVersion"] != POLICY_VERSION or model["layers"][-1]["activation"] != "linear":
        raise ValueError("Expected a policy checkpoint")
    return model, digest


def parameters(model):
    params = []
    for layer in model["layers"]:
        matrix = np.asarray(layer["weights"], dtype=np.float32).reshape(layer["outputs"], layer["inputs"])
        params.extend((matrix.T.copy(), np.asarray(layer["bias"], dtype=np.float32)))
    return params


def read_branches(directory):
    meta = json.loads((directory / "manifest.json").read_text(encoding="utf-8"))
    model, _ = read_model(meta["model"], meta["sha256"])
    dataset = Path(meta["dataset"])
    manifest = json.loads((dataset / "manifest.json").read_text(encoding="utf-8"))
    if model["columns"] != manifest["columns"] or manifest["version"] != POLICY_VERSION:
        raise ValueError("Branch schema mismatch")
    with (directory / "branches.jsonl").open(encoding="utf-8") as stream:
        rows = [json.loads(line) for line in stream]
    by_game = {r["game"]: r for r in rows}
    if len(rows) != meta["count"] or len(by_game) != len(rows):
        raise ValueError("Incomplete or duplicated branch games")
    seen_seeds = set()
    for split in (TRAIN, VALIDATION):
        binary = np.memmap(dataset / (split + ".bin"), dtype=np.int8, mode="r").reshape(-1, len(model["columns"]))
        offset = 0
        seeds = set()
        with (dataset / (split + ".jsonl")).open(encoding="utf-8") as stream:
            for line in stream:
                game = json.loads(line)
                seeds.add(game["seed"])
                row = by_game.get(game["hash"])
                for count, label, _, step, owner in game["labels"]:
                    if row and step == row["step"]:
                        if row["split"] != split or row["seed"] != game["seed"] or owner != row["owner"]:
                            raise ValueError("Incorrect split or branch origin")
                        indices = row["indices"]
                        if (len(set(indices)) != len(indices) or not indices or indices[0] != label
                                or min(indices) < 0 or max(indices) >= count or len(row["groups"]) != count
                                or not np.array_equal(binary[offset + np.array(indices)], row["features"])):
                            raise ValueError("Branch candidates do not match source decision")
                        n = meta["pairedSeeds"]
                        size = len(row["outcomes"])
                        if size not in (n, 2 * n) or len(row["seeds"]) != size or len(set(row["seeds"])) != size:
                            raise ValueError("Incorrect paired sample count")
                        del by_game[row["game"]]
                    offset += count
        if seeds & seen_seeds or offset != len(binary):
            raise ValueError("Shared seeds or broken decision index")
        seen_seeds |= seeds
    if by_game:
        raise ValueError("Missing source decisions")
    return meta, model, rows
