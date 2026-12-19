"""Decision-local pooling before the second ReLU of the action policy."""

from network import L2, backward, forward
import numpy as np

INDEPENDENT = "independent"
MEAN = "mean"
SOURCE_MEAN = "source-mean"
SOURCE_MAX = "source-max"
POOLING = (INDEPENDENT, MEAN, SOURCE_MEAN, SOURCE_MAX)


def context_width(method, width):
    if method not in POOLING:
        raise ValueError("Unknown policy context")
    return width * (2 if method == SOURCE_MAX else 1)


def add_context(params, method, seed):
    if method != INDEPENDENT:
        # Separate stream preserves the dense initialization and minibatch order across methods.
        rng = np.random.default_rng(seed)
        width = context_width(method, params[0].shape[1])
        params.append(rng.normal(0, 1 / np.sqrt(width), (width, params[2].shape[1])).astype(np.float32))


def segment_max(x, starts, counts):
    maximum = np.maximum.reduceat(x, starts)
    mask = x == np.repeat(maximum, counts, axis=0)
    ties = np.add.reduceat(mask, starts, dtype=x.dtype)

    def distribute(delta):
        return mask * np.repeat(delta / ties, counts, axis=0)

    return maximum, distribute


def pool(hidden, counts, starts, groups, method):
    if method == MEAN:
        means = np.add.reduceat(hidden, starts) / counts[:, None].astype(hidden.dtype)
        return means, lambda d: np.repeat(d / counts[:, None], counts, axis=0).astype(hidden.dtype)

    # Group IDs are local indices. Stable sorting also supports permuted or interleaved candidates.
    keys = groups + np.repeat(starts, counts)
    order = None
    if np.any(keys[1:] < keys[:-1]):
        order = np.argsort(keys, kind="stable")
        keys = keys[order]
        hidden = hidden[order]
    first = np.r_[0, np.flatnonzero(keys[1:] != keys[:-1]) + 1]
    sizes = np.diff(np.append(first, len(hidden)))
    group_starts = np.searchsorted(first, starts)
    n = np.diff(np.append(group_starts, len(first)))
    scale = n[:, None].astype(hidden.dtype)

    if method == SOURCE_MEAN:
        means = np.add.reduceat(hidden, first) / sizes[:, None].astype(hidden.dtype)
        context = np.add.reduceat(means, group_starts) / scale
    elif method == SOURCE_MAX:
        peaks, inner_back = segment_max(hidden, first, sizes)
        global_max, outer_back = segment_max(peaks, group_starts, n)
        context = np.column_stack((np.add.reduceat(peaks, group_starts) / scale, global_max))
    else:
        raise ValueError("Unknown pooling")

    def distribute(delta):
        if method == SOURCE_MAX:
            avg, peak = np.split(delta, 2, axis=1)
            out = inner_back(np.repeat(avg / scale, n, axis=0) + outer_back(peak))
        else:
            per_group = np.repeat(delta / scale, n, axis=0) / sizes[:, None].astype(hidden.dtype)
            out = np.repeat(per_group, sizes, axis=0)
        if order is None:
            return out
        restored = np.empty_like(out)
        restored[order] = out
        return restored

    return context, distribute


def predict(params, x, counts, starts, groups, method, offsets=None, mixer=None):
    if method == INDEPENDENT:
        if offsets is not None or mixer is not None:
            raise ValueError("Card projections require context pooling")
        return forward(params, x)
    w1, b1, w2, b2, w3, b3, u = params
    h = x @ w1 + b1
    if offsets is not None:
        h += offsets
    h = np.maximum(h, 0)
    context, distribute = pool(h, counts, starts, groups, method)
    raw = h @ w2 + b2 + np.repeat(context @ u, counts, axis=0)
    raw, back = mixer.forward(raw, counts) if mixer else (raw, None)
    z = np.maximum(raw, 0)
    return (x, h, z, context, distribute, starts, back), (z @ w3 + b3)[:, 0]


def gradients(params, cache, delta, method, decay=L2, hidden_delta=None, offset_gradient=None):
    if method == INDEPENDENT:
        if hidden_delta is not None or offset_gradient is not None:
            raise ValueError("Hidden gradients require a context policy")
        return backward(params, cache, delta, decay)
    x, h, z, context, distribute, starts, back = cache
    w1, _, w2, _, w3, _, u = params
    dz = delta @ w3.T
    if hidden_delta is not None:
        dz += hidden_delta
    dz *= z > 0
    if back:
        dz = back(dz)
    dc = np.add.reduceat(dz, starts)
    dh = (dz @ w2.T + distribute(dc @ u.T)) * (h > 0)
    if offset_gradient is not None:
        offset_gradient[:] = dh
    return [x.T @ dh + decay * w1, dh.sum(axis=0), h.T @ dz + decay * w2, dz.sum(axis=0),
            z.T @ delta + decay * w3, delta.sum(axis=0), context.T @ dc + decay * u]


def context_export(params, method):
    if method == INDEPENDENT:
        return params, None
    return params[:-1], {"method": method, "weights": params[-1].T.ravel().tolist()}
