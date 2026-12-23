"""Start an E12 policy from E11-D, aligning named inputs instead of positional indices."""
import hashlib
import json

import numpy as np

from policy_attention import EPSILON
from pooling import MEAN
from samples import CLIP


def checked(values, shape):
    data = np.asarray(values, dtype=np.float32)
    if data.shape != (int(np.prod(shape)),) or not np.isfinite(data).all():
        raise ValueError(f"Invalid checkpoint weights for {shape}")

    return data.reshape(shape)


def copy_dense(target, values):
    target[:] = checked(values, target.T.shape).T


def copy_rows(target, names, source, key="columns"):
    old = source[key]
    indices = {name: index for index, name in enumerate(old)}
    if len(indices) != len(old) or len(set(names)) != len(names):
        raise ValueError("Duplicate checkpoint input")
    values = checked(source["weights"], (len(old), target.shape[1]))
    target.fill(0)
    for i, name in enumerate(names):
        if name in indices:
            target[i] = values[indices[name]]

    return len(set(names).intersection(indices))


def transfer(path, manifest, params, cards, report):
    raw = path.read_bytes()
    model = json.loads(raw)
    context = model["context"]
    spec = context["entities"]
    if (model["modelVersion"] != 1 or model["featureVersion"] != manifest["version"] or
            model["columns"] != manifest["columns"] or model["clip"] != CLIP or context["method"] != MEAN or
            any(k in spec for k in ("actions", "secondBlock", "zonePooling")) or
            spec["method"] != cards.method or spec["columns"] != cards.columns or
            spec["width"] != cards.width or spec["heads"] != cards.heads or spec["epsilon"] != EPSILON or
            spec["definitions"].get("literalIds") is not False or cards.definitions.table.get("literalIds") is not False or
            spec["definitions"]["version"] != cards.definitions.table["version"] or
            spec["observation"]["version"] != cards.observation["version"]):
        raise ValueError("Expected matching E11-D policy and E12 input schema")

    for i, (layer, weight, bias) in enumerate(zip(model["layers"], params[:-1:2], params[1:-1:2], strict=True)):
        activation = "linear" if i == len(model["layers"]) - 1 else "relu"
        if (layer["inputs"], layer["outputs"]) != weight.shape or layer["activation"] != activation:
            raise ValueError("Policy layer dimensions changed")
        copy_dense(weight, layer["weights"])
        bias[:] = checked(layer["bias"], bias.shape)
    copy_dense(params[-1], context["weights"])
    for target, values in zip(cards.params[:cards.first_end - 1], spec["matrices"], strict=True):
        copy_dense(target, values)
    # The new block and the attention pool retain their identity initializations.
    relations = copy_rows(cards.params[cards.first_end - 1], cards.types, spec["relations"], "types")
    states = copy_rows(cards.params[-2], cards.observation["columns"], spec["observation"])
    rules = copy_rows(cards.params[-1], cards.definitions.table["columns"], spec["definitions"])
    if relations != len(spec["relations"]["types"]) or not states or not rules:
        raise ValueError("Missing E11-D features in the destination")
    # Definition parameters belong to named input columns, not part indices.
    # The current catalog rebuilds parts and references against its own table.
    report["initialPolicy"] = dict(
        sha256=hashlib.sha256(raw).hexdigest(), relations=relations, states=states, rules=rules,
        droppedStates=len(spec["observation"]["columns"]) - states, newStates=cards.state_width - states,
        droppedRules=len(spec["definitions"]["columns"]) - rules, newRules=cards.definitions.shape[0] - rules,
        newRelations=len(cards.types) - relations,
        changedParts=spec["definitions"].get("parts") != cards.definitions.table["parts"])
    shape = (len(model["columns"]),)

    return checked(model["mean"], shape), checked(model["inverseStd"], shape)
