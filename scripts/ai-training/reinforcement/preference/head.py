"""Low-rank state-gated action correction on top of a frozen object policy."""
import json

import numpy as np
import torch

from samples import column_scaler

RANK = 16
MIN_STD = .25
CLIP = 4.
VERSION = 1


def scale(rows, weights):
    mean, inverse = column_scaler(rows, weights)

    return mean, np.minimum(inverse, 1 / MIN_STD)


def scalers(train, raw):
    # Split a decision's share of its game equally across its legal moves.
    arm = np.concatenate([r.actions for r in train])
    weights = np.concatenate([np.full(len(r.actions), r.mass / len(r.actions)) for r in train])
    am, ai = scale(arm, weights)
    # The original actor already standardized the raw candidate columns.
    # Re-standardizing them can amplify rarely observed flags.
    ai[:raw] = np.minimum(ai[:raw], 1)
    sm, si = scale(np.stack([r.shared for r in train]), np.array([r.mass for r in train]))

    return [(am, ai), (sm, si)]


def transform(x, scaler):
    mean, inverse = scaler
    return np.clip((x - mean) * inverse, -CLIP, CLIP)


def initialize(scaling, raw, rng):
    actions, state = (len(pair[0]) for pair in scaling)
    if not 0 < raw < actions:
        raise ValueError("Missing candidate features or penultimate embedding")
    project = rng.normal(size=(actions, RANK)).astype(np.float32) / np.sqrt(np.float32(2))
    gate = np.zeros((state, RANK), np.float32)
    bias = np.zeros(RANK, np.float32)

    return [project, gate, bias]


def factors(scaling, raw):
    actions, state = (len(pair[0]) for pair in scaling)
    weight = np.concatenate((np.full(raw, raw ** -.5), np.full(actions - raw, (actions - raw) ** -.5)))

    return weight.astype(np.float32), np.float32(state ** -.5)


def forward(params, actions, state):
    project, gate, bias = params

    return ((actions @ project) * (state @ gate + bias)[:, None]).sum(dim=-1)


def export(path, params, scaling, raw, policy):
    a, s = factors(scaling, raw)
    project, gate, bias = params
    layers = []
    for matrix, (mean, inverse) in zip((project * a[:, None], gate * s), scaling, strict=True):
        layers.append(dict(mean=mean.tolist(), inverse=inverse.tolist(), weights=matrix.T.ravel().tolist()))
    head = dict(version=VERSION, policy=policy, rawWidth=raw, clip=CLIP, rank=RANK,
                layers=layers, bias=bias.tolist())
    path.write_text(json.dumps(head, allow_nan=False, separators=(",", ":")), encoding="utf8")


def predictor(path, policy, *, runtime=False):
    head = json.loads(path.read_bytes())
    if head["policy"] != policy or head["version"] != VERSION:
        raise ValueError("Head does not belong to this policy")
    rank, raw, clip = head["rank"], head["rawWidth"], head["clip"]
    bias = np.array(head["bias"], np.float32)
    layers = []
    for layer in head["layers"]:
        mean = np.asarray(layer["mean"], np.float32)
        inverse = np.asarray(layer["inverse"], np.float32)
        weight = np.asarray(layer["weights"], np.float32).reshape(rank, len(mean)).T
        if inverse.shape != mean.shape or not all(np.isfinite(x).all() for x in (weight, mean, inverse, bias)):
            raise ValueError("Invalid preference parameters")
        layers.append((weight, mean, inverse))
    if (len(layers) != 2 or bias.shape != (rank,) or not 0 < raw < len(layers[0][0])
            or not 0 < clip < np.inf):
        raise ValueError("Invalid preference layout")

    def apply(x, index):
        weight, mean, inverse = layers[index]
        normalized = np.clip((x - mean) * inverse, -clip, clip)
        if runtime:
            # JS dense layers accumulate in Number and round at the Float32Array boundary.
            projected = np.matmul(normalized, weight, dtype=np.float64)
            if index == 1:
                projected += bias
            return projected.astype(np.float32).astype(np.float64)

        return normalized @ weight

    def predict(scores, actions, state):
        if runtime:
            # Add the terms to the base score in policy.ts order, also for tied candidates.
            products = apply(actions, 0) * apply(state, 1)[:, None]
            return np.cumsum(np.concatenate((scores[..., None], products), axis=-1), axis=-1)[..., -1]

        return scores + (apply(actions, 0) * (apply(state, 1) + bias)[:, None]).sum(axis=-1)

    @torch.no_grad()
    def score_batch(encoded):
        logits, context, zones, x, _, hidden = encoded
        # The expensive encoder runs on the GPU. The small exported correction
        # can be evaluated with the same CPU arithmetic used in the parity test.
        state = torch.cat((context, zones), dim=-1).cpu().numpy()
        actions = torch.cat((x[:, :, -raw:], hidden), dim=-1).cpu().numpy()

        return predict(logits.cpu().numpy(), actions, state)

    return predict, score_batch
