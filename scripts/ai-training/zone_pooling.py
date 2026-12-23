"""Residual zone readout shared by the policy and its frozen value inputs."""
import numpy as np

from policy_attention import normalize


def pool(tokens, zones, indices, means, queries, output, heads):
    # Only real zone members are present here. Role rows never enter this softmax.
    total, width = means.shape
    depth = width // heads
    q = queries.reshape(len(queries), heads, depth)
    owner = zones % len(q)
    x = tokens[indices].reshape(-1, heads, depth)
    norm, back = normalize(tokens[indices])
    keys = norm.reshape(x.shape)
    scores = (keys * q[owner]).sum(axis=-1) / np.sqrt(depth)
    peak = np.full((total, heads), -np.inf, dtype=scores.dtype)
    np.maximum.at(peak, zones, scores)
    weights = np.exp(scores - peak[zones])
    denom = np.zeros_like(peak)
    np.add.at(denom, zones, weights)
    weights /= denom[zones]
    values = np.zeros((total, heads, depth), dtype=tokens.dtype)
    np.add.at(values, zones, x * weights[..., None])
    counts = np.bincount(zones, minlength=total)
    active = counts > 0
    lse = np.zeros_like(peak)
    lse[active] = peak[active] + np.log(denom[active])
    features = np.column_stack((values.reshape(means.shape) - means, np.log1p(counts), lse)).astype(tokens.dtype)

    def backward(delta):
        d = delta @ output.T
        dv = d[:, :width].reshape(values.shape)[zones]
        ds = weights * ((dv * (x - values[zones])).sum(axis=-1) + d[zones, width + 1:])
        dq = np.zeros_like(q)
        np.add.at(dq, owner, keys * ds[..., None] / np.sqrt(depth))
        dk = q[owner] * ds[..., None] / np.sqrt(depth)
        dx = np.zeros_like(tokens)
        np.add.at(dx, indices, back(dk.reshape(norm.shape)) + (weights[..., None] * dv).reshape(norm.shape))

        return delta - d[:, :width], dx, [dq.reshape(queries.shape), features.T @ delta]

    return means + features @ output, backward


def device_features(tokens, normalized, refs, means, queries, heads):
    import torch
    # Paired updates store consecutive batches, each with its own queries and projection.
    size, slots, width = tokens.shape
    shared = refs.shape[1]
    depth = width // heads
    keys = normalized.reshape(size, slots, heads, depth).transpose(1, 2)
    q = queries.reshape(-1, shared, heads, depth).transpose(1, 2)
    if len(q) > 1:
        q = q.repeat_interleave(size // len(q), dim=0)
    scores = (q @ keys.transpose(2, 3)) * (depth ** -.5)
    members = torch.sign(refs)
    counts = members.sum(dim=-1, keepdim=True)
    valid = torch.sign(counts)
    scores = scores + (members[:, None] - 1) * 1e4
    peak = scores.detach().amax(dim=-1, keepdim=True)
    weights = torch.exp(scores - peak) * members[:, None]
    denom = weights.sum(dim=-1, keepdim=True) + (1 - valid[:, None])
    lse = (peak + torch.log(denom)).squeeze(-1).transpose(1, 2) * valid
    values = tokens.reshape(size, slots, heads, depth).transpose(1, 2)
    weighted = (weights / denom @ values).transpose(1, 2).reshape(size, shared, width)
    return torch.cat((weighted - means, torch.log(counts + 1), lse), dim=-1)
