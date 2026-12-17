"""Validate paired experiments against their original policy decision groups."""

import hashlib
import json
from pathlib import Path

from train_policy import CONTEXT_VERSIONS, STATIC_VERSION
from pooling import context_width
from samples import TRAIN, VALIDATION

import numpy as np


def read_model(path, expected=None):
    raw = Path(path).read_bytes()
    digest = hashlib.sha256(raw).hexdigest()
    if expected and digest != expected:
        raise ValueError("Checkpoint hash mismatch")
    model = json.loads(raw)
    if model["featureVersion"] not in (STATIC_VERSION, *CONTEXT_VERSIONS) or model["layers"][-1]["activation"] != "linear":
        raise ValueError("Expected a policy checkpoint")
    return model, digest


def parameters(model):
    params = []
    for layer in model["layers"]:
        matrix = np.asarray(layer["weights"], dtype=np.float32).reshape(layer["outputs"], layer["inputs"])
        params.extend((matrix.T.copy(), np.asarray(layer["bias"], dtype=np.float32)))
    if "context" in model:
        context = model["context"]
        if "entities" in context:
            raise ValueError("Fine-tuning requires the entity encoder and its input tables")
        if "cards" in context:
            raise ValueError("Fine-tuning requires the selected card encoder and its input tables")
        width = context_width(context["method"], params[0].shape[1])
        params.append(np.asarray(context["weights"], dtype=np.float32).reshape(params[2].shape[1], width).T.copy())
    return params


def read_branches(directory, training_data=None):
    meta = json.loads((directory / "manifest.json").read_text(encoding="utf-8"))
    model, _ = read_model(meta["model"], meta["sha256"])
    dataset = Path(meta["dataset"])
    manifest = json.loads((dataset / "manifest.json").read_text(encoding="utf-8"))
    if model["columns"] != manifest["columns"] or manifest["version"] != model["featureVersion"]:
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
        features = training_data or dataset
        current = np.memmap(features / (split + ".bin"), dtype=np.int8, mode="r").reshape(-1, len(model["columns"]))
        index = split + ".jsonl"
        decision = 0
        with (dataset / index).open(encoding="utf-8") as stream, (features / index).open(encoding="utf-8") as fresh:
            for line, other in zip(stream, fresh, strict=True):
                game = json.loads(line)
                updated = json.loads(other)
                if (game["seed"], game["hash"]) != (updated["seed"], updated["hash"]):
                    raise ValueError("Re-encoded game order differs")
                seeds.add(game["seed"])
                row = by_game.get(game["hash"])
                for old, new in zip(game["labels"], updated["labels"], strict=True):
                    if old[:5] != new[:5]:
                        raise ValueError("Re-encoded decision differs")
                    count, label, _, step, owner = old[:5]
                    if row and step == row["step"]:
                        if row["split"] != split or row["seed"] != game["seed"] or owner != row["owner"]:
                            raise ValueError("Incorrect split or branch origin")
                        indices = row["indices"]
                        if (len(set(indices)) != len(indices) or not indices or indices[0] != label
                                or min(indices) < 0 or max(indices) >= count or len(row["groups"]) != count
                                or not np.array_equal(binary[offset + np.array(indices)], row["features"])):
                            raise ValueError("Branch candidates do not match source decision")
                        if len(new) > 5 and new[5] != row["groups"]:
                            raise ValueError("Source group mismatch")
                        row["decision"] = decision
                        row["features"] = current[offset + np.asarray(indices)].tolist()
                        n = meta["pairedSeeds"]
                        size = len(row["outcomes"])
                        if size not in (n, 2 * n) or len(row["seeds"]) != size or len(set(row["seeds"])) != size:
                            raise ValueError("Incorrect paired sample count")
                        del by_game[row["game"]]
                    offset += count
                    decision += 1
        if seeds & seen_seeds or offset != len(binary) or offset != len(current):
            raise ValueError("Shared seeds or broken decision index")
        seen_seeds |= seeds
    if by_game:
        raise ValueError("Missing source decisions")
    return meta, model, rows
