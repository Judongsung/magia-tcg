"""Decision-local multi-head attention over variable-length sequences."""

import numpy as np

SELF = "self"
CROSS = "cross"
METHODS = (SELF, CROSS)
HEADS = 2
EPSILON = 1e-5
BUCKET_SIZE = 32


def normalize(x):
    centered = x - x.mean(axis=-1, keepdims=True)
    inv = 1 / np.sqrt(np.mean(centered ** 2, axis=-1, keepdims=True) + EPSILON)
    y = centered * inv

    def backward(d):
        return (d - d.mean(axis=-1, keepdims=True) - y * (d * y).mean(axis=-1, keepdims=True)) * inv

    return y, backward


def attend(q, k, v, counts, lengths, heads=HEADS, relations=None):
    width = q.shape[1] // heads
    scale = width ** -0.5
    queries = np.arange(max(counts)) < counts[:, None]
    keys = queries if lengths is counts else np.arange(max(lengths)) < lengths[:, None]

    def pack(raw, mask):
        padded = np.zeros((*mask.shape, heads, width), dtype=raw.dtype)
        padded[mask] = raw.reshape(-1, heads, width)
        return padded.transpose(0, 2, 1, 3)

    def unpack(tensor, mask):
        return tensor.transpose(0, 2, 1, 3)[mask].reshape(-1, heads * width)

    query = pack(q, queries)
    key = pack(k, keys)
    value = pack(v, keys)
    scores = (query @ key.swapaxes(-1, -2)) * scale
    if relations is not None:
        edges, bias = relations
        source, target, kind = np.concatenate(edges).T
        batch = np.repeat(np.arange(len(edges)), [len(e) for e in edges])
        pairs = (batch, source, target)
        # Multiple mechanics can connect the same ordered pair.
        np.add.at(scores.transpose(0, 2, 3, 1), pairs, bias[kind])
    scores = np.where(keys[:, None, None, :], scores, -np.inf)
    weights = np.exp(scores - scores.max(axis=-1, keepdims=True))
    weights /= weights.sum(axis=-1, keepdims=True)

    def backward(d):
        dm = pack(d, queries)
        dw = dm @ value.swapaxes(-1, -2)
        error = dw - (dw * weights).sum(axis=-1, keepdims=True)
        ds = scale * weights * error
        gradients = (unpack(ds @ key, queries), unpack(ds.swapaxes(-1, -2) @ query, keys),
                     unpack(weights.swapaxes(-1, -2) @ dm, keys))
        if relations is not None:
            db = np.zeros_like(bias)
            # Bias is added after scaling QK. Its gradient has no head-size factor.
            np.add.at(db, kind, weights.transpose(0, 2, 3, 1)[pairs] * error.transpose(0, 2, 3, 1)[pairs])
            return *gradients, db
        return gradients

    return unpack(weights @ value, queries), backward


def bucketed(q, k, v, counts, lengths, heads=HEADS, relations=None, bucket_size=BUCKET_SIZE):
    # A single high-fanout action should not pad an entire optimizer batch.
    if len(counts) <= bucket_size:
        return attend(q, k, v, counts, lengths, heads, relations)

    def rows(sizes, batch):
        starts = np.cumsum(sizes) - sizes
        n = sizes[batch]
        return np.arange(n.sum()) + np.repeat(starts[batch] - (np.cumsum(n) - n), n)

    result = np.empty_like(q)
    calls = []
    order = np.argsort(counts, kind="stable")
    for batch in np.array_split(order, (len(order) + bucket_size - 1) // bucket_size):
        a = rows(counts, batch)
        b = a if lengths is counts else rows(lengths, batch)
        local = None if relations is None else ([relations[0][i] for i in batch], relations[1])
        result[a], back = attend(q[a], k[b], v[b], counts[batch], lengths[batch], heads, local)
        calls.append((a, b, back))

    def backward(d):
        dq, dk, dv = np.empty_like(q), np.empty_like(k), np.empty_like(v)
        if relations is not None:
            db = np.zeros_like(relations[1])
        for a, b, back in calls:
            dq[a], dk[b], dv[b], *bias = back(d[a])
            if relations is not None:
                db += bias[0]
        if relations is not None:
            return dq, dk, dv, db
        return dq, dk, dv

    return result, backward


class ActionAttention:
    """One batch. E1 reads the actions themselves, E2 reads encoded objects."""

    def __init__(self, params, memory=None, heads=HEADS):
        self.heads = heads
        self.params = params
        self.memory = memory
        self.memory_grad = None
        self.grads = None

    def forward(self, actions, counts):
        query, kv, out = self.params
        normalized, back_query = normalize(actions)
        if self.memory is None:
            source, lengths = normalized, counts
        else:
            tokens, lengths = self.memory
            source, back_memory = normalize(tokens)
        k, v = np.split(source @ kv, 2, axis=1)
        mixed, back = bucketed(normalized @ query, k, v, counts, lengths, self.heads)

        def backward(d):
            dq, dk, dv = back(d @ out.T)
            dkv = np.column_stack((dk, dv))
            self.grads = [normalized.T @ dq, source.T @ dkv, mixed.T @ d]
            da = dq @ query.T
            if self.memory is None:
                da += dkv @ kv.T
            else:
                self.memory_grad = back_memory(dkv @ kv.T)
            return d + back_query(da)

        return actions + mixed @ out, backward
