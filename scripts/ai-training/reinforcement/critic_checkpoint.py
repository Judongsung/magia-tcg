"""Shared dense critic checkpoint format. Layers are stored as w1, b1, w2, b2, ..."""

import numpy as np


def save_critic(path, params, mean, inverse, clip):
    layers = {}
    for i, (weight, bias) in enumerate(zip(params[::2], params[1::2], strict=True), 1):
        layers[f"w{i}"] = weight
        layers[f"b{i}"] = bias

    np.savez(path, mean=mean, inverse=inverse, clip=clip, **layers)


def load_critic(path):
    with np.load(path, allow_pickle=False) as saved:
        mean, inverse, clip = saved["mean"], saved["inverse"], saved["clip"]
        keys = set(saved.files) - {"mean", "inverse", "clip"}
        params = []
        width = len(mean)
        for i in range(1, len(keys) // 2 + 1):
            if not {f"w{i}", f"b{i}"} <= keys:
                raise ValueError(f"Missing critic layer {i}")
            weight, bias = saved[f"w{i}"], saved[f"b{i}"]
            if bias.ndim != 1 or weight.shape != (width, bias.size):
                raise ValueError(f"Invalid critic layer {i} dimensions")
            params.extend((weight, bias))
            width = bias.size
        if not params or len(params) != len(keys) or width != 1:
            raise ValueError("Expected a complete scalar critic")

    return params, mean, inverse, clip
