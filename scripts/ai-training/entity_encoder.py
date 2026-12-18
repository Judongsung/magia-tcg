"""Object encoder shared by all actions in one decision. Only the attention matrix uses padding."""

import json

import numpy as np

from samples import TRAIN

MEAN = "mean"
ATTENTION = "attention"
TOKEN_MLP = "token-mlp"
METHODS = (MEAN, ATTENTION, TOKEN_MLP)
WIDTH = 32
HEADS = 2
EXPANSION = 2
EPSILON = 1e-5
BOARD_ZONES = 3
PILE_ZONES = 4
PILE_OWNER = "enemyPile"
ROLES = 3  # source, placement, selected targets
HUMAN = "human"


def normalize(x):
    centered = x - x.mean(axis=-1, keepdims=True)
    inv = 1 / np.sqrt(np.mean(centered ** 2, axis=-1, keepdims=True) + EPSILON)
    y = centered * inv

    def backward(d):
        return (d - d.mean(axis=-1, keepdims=True) - y * (d * y).mean(axis=-1, keepdims=True)) * inv

    return y, backward


def residual_mlp(x, expand, shrink):
    z, z_back = normalize(x)
    hidden = np.maximum(z @ expand, 0)

    def backward(d):
        dh = (d @ shrink.T) * (hidden > 0)
        return d + z_back(dh @ expand.T), [z.T @ dh, hidden.T @ d]

    return x + hidden @ shrink, backward


def attention(x, lengths, params):
    qkv, out, expand, shrink = params
    width = x.shape[-1] // HEADS
    limit = int(max(lengths))
    valid = np.arange(limit) < lengths[:, None]
    shape = (len(lengths), limit, HEADS, width)
    scale = width ** -0.5

    def pack(raw):
        padded = np.zeros(shape, dtype=x.dtype)
        padded[valid] = raw.reshape(-1, HEADS, width)
        return padded.transpose(0, 2, 1, 3)

    def unpack(tensor):
        return tensor.transpose(0, 2, 1, 3)[valid].reshape(len(x), -1)

    norm, norm_back = normalize(x)
    q, k, v = map(pack, np.split(norm @ qkv, 3, axis=-1))
    scores = (q @ k.swapaxes(-1, -2)) * scale
    scores = np.where(valid[:, None, None, :], scores, -np.inf)
    weights = np.exp(scores - scores.max(axis=-1, keepdims=True))
    weights /= weights.sum(axis=-1, keepdims=True)
    mixed = unpack(weights @ v)
    result, back = residual_mlp(x + mixed @ out, expand, shrink)

    def backward(d):
        dy, grads = back(d)
        dm = pack(dy @ out.T)
        dw = dm @ v.swapaxes(-1, -2)
        ds = scale * weights * (dw - (dw * weights).sum(axis=-1, keepdims=True))
        dqkv = np.column_stack([unpack(ds @ k), unpack(ds.swapaxes(-1, -2) @ q),
                                unpack(weights.swapaxes(-1, -2) @ dm)])
        return dy + norm_back(dqkv @ qkv.T), [norm.T @ dqkv, mixed.T @ dy, *grads]

    return result, backward


def token_mlp(x, lengths, params):
    # Match attention's two pre-normalized residual branches without mixing tokens.
    first, first_back = residual_mlp(x, *params[:2])
    result, last_back = residual_mlp(first, *params[2:])

    def backward(delta):
        d, last = last_back(delta)
        dx, early = first_back(d)
        return dx, [*early, *last]

    return result, backward


def zone_count(columns):
    return BOARD_ZONES + (PILE_ZONES if PILE_OWNER in columns else 0)


def read_table(path, columns):
    shared = zone_count(columns)
    table = []
    with path.open(encoding="utf-8") as file:
        for line in file:
            row = json.loads(line)
            tokens = np.array(row["tokens"], np.float32)
            refs = row["refs"]
            if tokens.shape != (len(tokens), len(columns)) or not len(tokens) or not np.isfinite(tokens).all():
                raise ValueError("Invalid entity features")
            if len(row["zones"]) != shared:
                raise ValueError("Invalid zone count")
            edges = []

            def add(group, ids):
                for index in ids:
                    if not 0 <= index < len(tokens):
                        raise ValueError("Invalid entity reference")
                    edges.append((group, index, 1 / len(ids)))

            for zone, indices in enumerate(row["zones"]):
                add(zone, indices)
            for i, (source, slot, *targets) in enumerate(refs):
                base = shared + i * ROLES
                for j, index in enumerate((source, slot)):
                    if index != -1:
                        add(base + j, [index])
                add(base + ROLES - 1, targets)
            table.append((tokens, np.array(edges, np.float32), len(refs)))

    return table


def readout(items, shared=BOARD_ZONES):
    lengths = np.array([len(t) for t, _, _ in items])
    counts = np.array([n for _, _, n in items])
    sizes = counts * ROLES + shared
    starts = np.cumsum(sizes) - sizes
    offsets = np.repeat(np.column_stack((starts, np.cumsum(lengths) - lengths)), [len(e) for _, e, _ in items], axis=0)
    edges = np.concatenate([e for _, e, _ in items])
    groups, ids = (edges[:, :2].astype(int) + offsets).T
    scales = edges[:, 2:]
    zones = (starts[:, None] + np.arange(shared)).ravel()
    moves = np.ones(sizes.sum(), dtype=bool)
    moves[zones] = False
    indices = np.cumsum(counts) - counts

    def gather(hidden):
        values = np.zeros((len(moves), WIDTH), dtype=hidden.dtype)
        np.add.at(values, groups, hidden[ids] * scales)
        context = values[zones].reshape(len(items), -1)
        return np.column_stack((np.repeat(context, counts, axis=0), values[moves].reshape(counts.sum(), -1)))

    def scatter(delta):
        dv = np.zeros((len(moves), WIDTH), dtype=delta.dtype)
        dv[zones] = np.add.reduceat(delta[:, :shared * WIDTH], indices).reshape(-1, WIDTH)
        dv[moves] = delta[:, shared * WIDTH:].reshape(-1, WIDTH)
        dx = np.zeros((lengths.sum(), WIDTH), dtype=delta.dtype)
        np.add.at(dx, ids, dv[groups] * scales)
        return dx

    return lengths, gather, scatter


class Encoder:
    def __init__(self, folder, training, hidden, seed, method, human):
        self.folder, self.method = folder, method
        self.columns = json.loads((folder / "manifest.json").read_text(encoding="utf-8"))["columns"]
        self.tables = {}
        self.load(TRAIN, training)
        if human:
            self.tables[HUMAN] = read_table(folder / "human.jsonl", self.columns)
            expected = json.loads((human / "manifest.json").read_text(encoding="utf-8"))["splits"][TRAIN]["decisions"]
            if len(self.tables[HUMAN]) != expected:
                raise ValueError("Unexpected number of human decisions")
        rng = np.random.default_rng(seed + 2)

        def matrix(n, m):
            return rng.normal(0, n ** -0.5, (n, m)).astype(np.float32)

        self.shared = zone_count(self.columns)
        self.params = [matrix(len(self.columns), WIDTH), matrix(WIDTH * (self.shared + ROLES), hidden)]
        if method in (ATTENTION, TOKEN_MLP):
            if method == ATTENTION:
                self.params.extend([matrix(WIDTH, 3 * WIDTH), matrix(WIDTH, WIDTH)])
            else:
                self.params.extend([matrix(WIDTH, WIDTH * EXPANSION), matrix(WIDTH * EXPANSION, WIDTH)])
            self.params.extend([matrix(WIDTH, WIDTH * EXPANSION), matrix(WIDTH * EXPANSION, WIDTH)])
        elif method != MEAN:
            raise ValueError("Invalid object encoder")

    def load(self, split, data):
        table = read_table(self.folder / (split + ".jsonl"), self.columns)
        if not np.array_equal([n for _, _, n in table], data.counts):
            raise ValueError("Decision sizes do not match entity table")
        self.tables[id(data)] = table

    def release(self):
        self.tables.clear()

    def project(self, data, batch, *, evaluating=False, extra=None):
        items = [self.tables[id(data)][i] for i in batch]
        if extra is not None:
            human, indices, _ = extra
            added = [self.tables[HUMAN][i] for i in indices]
            if not np.array_equal([n for _, _, n in added], human.counts[indices]):
                raise ValueError("Human labels do not match entity table")
            items.extend(added)
        x = np.concatenate([t for t, _, _ in items])
        # Keep equal ability/target rows identical across BLAS tail blocks.
        # first_maximum compares the rounded offsets when breaking action ties.
        if evaluating:
            x = x.astype(np.float64)
        lengths, gather, scatter = readout(items, self.shared)
        embed, projection, *block = self.params
        hidden = np.maximum(x @ embed, 0)
        if block:
            transform = token_mlp if self.method == TOKEN_MLP else attention
            encoded, back = transform(hidden, lengths, block)
        values = gather(encoded if block else hidden)

        def backward(delta):
            dh = scatter(delta @ projection.T)
            dh, grads = back(dh) if block else (dh, [])
            return [x.T @ (dh * (hidden > 0)), values.T @ delta, *grads]

        return (values @ projection).astype(np.float32, copy=False), backward

    def export(self):
        return dict(method=self.method, columns=self.columns, width=WIDTH, heads=HEADS, epsilon=EPSILON,
                    matrices=[p.T.ravel().tolist() for p in self.params])
