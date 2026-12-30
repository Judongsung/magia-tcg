"""Object encoder shared by all actions in one decision. Only the attention matrix uses padding."""

import copy
import json
from functools import lru_cache

import numpy as np
from definition_encoder import Definitions
from entity_batches import EntityBatches
import observation
import zone_pooling

from policy_attention import ActionAttention, CROSS, HEADS, EPSILON, bucketed, normalize
from samples import TRAIN

MEAN = "mean"
ATTENTION = "attention"
TOKEN_MLP = "token-mlp"
METHODS = (MEAN, ATTENTION, TOKEN_MLP)
WIDTH = 32
WIDTHS = (WIDTH, 64)
HEAD_SIZE = WIDTH // HEADS
ENTITY_BUCKET_SIZE = 96
EXPANSION = 2
BOARD_ZONES = 3
PILE_ZONES = 4
PILE_OWNER = "enemyPile"
ROLES = 3  # source, placement, selected targets
HUMAN = "human"
SPATIAL_PREFIX = "relative."


def export_e12(spec, params):
    """Write the second attention block and zone pooling to an existing encoder spec."""
    *block, relations, query, output = params
    spec["secondBlock"] = dict(matrices=[p.T.ravel().tolist() for p in block], relationWeights=relations.ravel().tolist())
    spec["zonePooling"] = dict(queries=query.ravel().tolist(), output=output.T.ravel().tolist())


@lru_cache(maxsize=16)
def lane_pairs(lanes, first):
    width = len(lanes) // 2
    distances = 2 * width - 1
    ids = np.arange(len(lanes))
    rows, columns = np.divmod(ids, width)
    pairs = rows[:, None] * 2 + rows
    types = first + pairs * distances + columns - columns[:, None] + width - 1

    return np.column_stack((np.repeat(lanes, len(lanes)), np.tile(lanes, len(lanes)), types.ravel())).astype(np.int32)


def residual_mlp(x, expand, shrink):
    z, z_back = normalize(x)
    hidden = np.maximum(z @ expand, 0)

    def backward(d):
        dh = (d @ shrink.T) * (hidden > 0)
        return d + z_back(dh @ expand.T), [z.T @ dh, hidden.T @ d]

    return x + hidden @ shrink, backward


def attention(x, lengths, params, edges=None):
    qkv, out, expand, shrink = params[:4]
    heads = x.shape[1] // HEAD_SIZE
    relations = None if edges is None else (edges, params[4])
    norm, norm_back = normalize(x)
    q, k, v = np.split(norm @ qkv, 3, axis=-1)
    mixed, back_attention = bucketed(q, k, v, lengths, lengths, heads, relations, ENTITY_BUCKET_SIZE)
    result, back = residual_mlp(x + mixed @ out, expand, shrink)

    def backward(d):
        dy, grads = back(d)
        gradients = back_attention(dy @ out.T)
        dqkv = np.column_stack(gradients[:3])
        return dy + norm_back(dqkv @ qkv.T), [norm.T @ dqkv, mixed.T @ dy, *grads, *gradients[3:]]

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


def read_edges(row, size, types):
    if not types:
        return None
    if not isinstance(row.get("edges"), list):
        raise ValueError("Missing relation edges")
    spatial = types[-1].startswith(SPATIAL_PREFIX)
    if spatial != ("lanes" in row):
        raise ValueError("Board lanes and policy schema disagree")
    edges = np.asarray(row["edges"]) if row["edges"] else np.empty((0, 3), dtype=np.int32)
    if (edges.shape != (len(edges), 3) or edges.dtype.kind not in "iu" or
            np.any(edges < 0) or np.any(edges[:, :2] >= size) or np.any(edges[:, 2] >= len(types))):
        raise ValueError("Invalid relation edges")
    if spatial:
        lanes = tuple(row["lanes"])
        first = len(types) - 4 * (len(lanes) - 1)
        if (not lanes or len(lanes) % 2 or len(set(lanes)) != len(lanes)
                or any(type(i) is not int or not 0 <= i < size for i in lanes)
                or first < 0 or types[first] != SPATIAL_PREFIX + "0" or np.any(edges[:, 2] >= first)):
            raise ValueError("Invalid spatial relation table")
        return np.concatenate((edges.astype(np.int32), lane_pairs(lanes, first)))

    return edges.astype(np.int32, copy=False)


def read_table(path, columns, types=(), definitions=None, state_width=0, *, stream=None, counts=None):
    with path.open(encoding="utf-8") as file:
        items = iter_rows(map(json.loads, file), columns, types, definitions, state_width)
        return list(items) if stream is None else EntityBatches(stream, items, counts)


def iter_rows(rows, columns, types=(), definitions=None, state_width=0):
    shared = zone_count(columns)
    for row in rows:
        tokens = np.array(row["tokens"], np.float32)
        refs = row["refs"]
        if tokens.shape != (len(tokens), len(columns)) or not len(tokens) or not np.isfinite(tokens).all():
            raise ValueError("Invalid entity features")
        if len(row["zones"]) != shared:
            raise ValueError("Invalid zone count")
        edges = []

        def add(group, ids, ordered=False):
            for position, index in enumerate(ids):
                if not 0 <= index < len(tokens):
                    raise ValueError("Invalid entity reference")
                weight = 2 * (len(ids) - position) / (len(ids) * (len(ids) + 1)) if ordered else 1 / len(ids)
                edges.append((group, index, weight))

        for zone, indices in enumerate(row["zones"]):
            add(zone, indices)
        for i, (source, slot, *targets) in enumerate(refs):
            base = shared + i * ROLES
            for j, index in enumerate((source, slot)):
                if index != -1:
                    add(base + j, [index])
            add(base + ROLES - 1, targets, definitions is not None and definitions.parts is not None)
        item = (tokens, np.array(edges, np.float32).reshape(-1, 3), len(refs), read_edges(row, len(tokens), types))
        if ("definitions" in row) != (definitions is not None):
            raise ValueError("Definition manifest and object table disagree")
        if definitions:
            item += (definitions.indices(row, len(tokens)),)
        if ("state" in row) != bool(state_width):
            raise ValueError("State manifest and rows disagree")
        if state_width:
            if not definitions or not row["state"]:
                raise ValueError("State inputs require definitions and nonempty rows")
            item += (observation.unpack(row["state"], len(tokens), state_width),)
        yield item


def readout(items, shared=BOARD_ZONES, width=WIDTH, pooling=None):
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

    pool_back = None

    def gather(hidden):
        nonlocal pool_back
        values = np.zeros((len(moves), width), dtype=hidden.dtype)
        np.add.at(values, groups, hidden[ids] * scales)
        if pooling:
            members = ~moves[groups]
            zone_ids = np.searchsorted(zones, groups[members])
            values[zones], pool_back = zone_pooling.pool(hidden, zone_ids, ids[members], values[zones], *pooling)
        context = values[zones].reshape(len(items), -1)
        return np.column_stack((np.repeat(context, counts, axis=0), values[moves].reshape(counts.sum(), -1)))

    def scatter(delta):
        dv = np.zeros((len(moves), width), dtype=delta.dtype)
        dv[zones] = np.add.reduceat(delta[:, :shared * width], indices).reshape(-1, width)
        dv[moves] = delta[:, shared * width:].reshape(-1, width)
        if pool_back:
            dv[zones], dx, grads = pool_back(dv[zones])
        else:
            dx = np.zeros((lengths.sum(), width), dtype=delta.dtype)
        np.add.at(dx, ids, dv[groups] * scales)
        return (dx, grads) if pool_back else dx

    return lengths, gather, scatter


class Encoder:
    def __init__(self, folder, training, hidden, seed, method, human, action_method=None, width=WIDTH, *, stream=None, e12=False):
        self.folder, self.method = folder, method
        meta = json.loads((folder / "manifest.json").read_text(encoding="utf-8"))
        self.columns = meta["columns"]
        self.types = meta.get("edgeTypes", [])
        if (width not in WIDTHS or not isinstance(self.types, list) or
                any(not isinstance(t, str) or not t for t in self.types) or len(set(self.types)) != len(self.types) or
                (self.types and method != ATTENTION)):
            raise ValueError("Invalid entity width or relation schema")
        self.width, self.heads = width, width // HEAD_SIZE
        self.definitions = Definitions(folder / meta["definitions"], width) if "definitions" in meta else None
        self.observation = meta.get("observation")
        self.state_width = observation.columns(self.observation) if self.observation is not None else 0
        if self.definitions and self.definitions.digest != meta.get("definitionHash"):
            raise ValueError("Definition catalog changed since collection")
        self.tables = {}
        # Streaming trainers decode one block at a time with iter_rows.
        if training is not None:
            self.load(TRAIN, training, stream=stream)
        if human is not None:
            self.load(HUMAN, human, stream=stream)
        rng = np.random.default_rng(seed + 2)

        def matrix(n, m):
            return rng.normal(0, n ** -0.5, (n, m)).astype(np.float32)

        self.shared = zone_count(self.columns)
        self.params = [matrix(len(self.columns), width), matrix(width * (self.shared + ROLES), hidden)]
        if method in (ATTENTION, TOKEN_MLP):
            if method == ATTENTION:
                self.params.extend([matrix(width, 3 * width), matrix(width, width)])
            else:
                self.params.extend([matrix(width, width * EXPANSION), matrix(width * EXPANSION, width)])
            self.params.extend([matrix(width, width * EXPANSION), matrix(width * EXPANSION, width)])
        elif method != MEAN:
            raise ValueError("Invalid object encoder")

        self.action_method = action_method
        if self.types:
            self.params.append(np.zeros((len(self.types), self.heads), np.float32))
        self.first_end = len(self.params)
        self.e12 = e12
        if e12:
            if (method != ATTENTION or not self.types or not self.definitions or
                    self.definitions.parts is None or not self.state_width):
                raise ValueError("E12 requires object attention with state and relations")
            # Both residual branches start as identities. QKV and expansion must remain trainable.
            extra = np.random.default_rng(seed + 12)
            self.params.extend([extra.normal(0, width ** -.5, self.params[2].shape).astype(np.float32), np.zeros_like(self.params[3]),
                                extra.normal(0, width ** -.5, self.params[4].shape).astype(np.float32), np.zeros_like(self.params[5]),
                                np.zeros_like(self.params[6])])
            self.pool_start = len(self.params)
            self.params.extend([extra.normal(0, .25, (self.shared, width)).astype(np.float32),
                                np.zeros((width + 1 + self.heads, width), np.float32)])
        self.base_count = len(self.params)
        if action_method:
            # Both variants start with an identity residual on the score path.
            size = hidden // 2
            self.params.extend([matrix(size, width), matrix(size if action_method != CROSS else width, 2 * width),
                                np.zeros((width, size), dtype=np.float32)])

        self.action_end = len(self.params)
        # E11 has state-only nodes. Two zero projections before ReLU would
        # permanently block their gradients. Keep E10 initialization intact.
        objects = self.definitions is not None and self.definitions.parts is not None
        if self.state_width:
            self.params.append(matrix(self.state_width, width) if objects else np.zeros((self.state_width, width), np.float32))
        if self.definitions:
            self.definition_rng = copy.deepcopy(rng)
            self.params.append(matrix(*self.definitions.shape) if objects else np.zeros(self.definitions.shape, np.float32))

    def literal_variant(self):
        """Share decoded decisions, but initialize C just as a standalone encoder."""
        meta = json.loads((self.folder / "manifest.json").read_text(encoding="utf-8"))
        pair = meta.get("pairedDefinitions")
        if not pair or not self.definitions or self.definitions.table.get("literalIds") is not False:
            raise ValueError("Paired training requires a dataset collected with --objects --paired")
        rules = Definitions(self.folder / pair["file"], self.width)
        if rules.digest != pair["sha256"] or rules.table.get("literalIds") is not True:
            raise ValueError("Invalid paired literal definition table")

        def layout(table):
            return [{k: v for k, v in row.items() if k != "features"}
                    for row in table["records"] + table.get("options", [])]

        if self.definitions.parts is None or rules.parts is None or layout(rules.table) != layout(self.definitions.table):
            raise ValueError("Incompatible paired definition indices")
        other = copy.copy(self)
        other.definitions = rules
        rng = copy.deepcopy(self.definition_rng)
        weights = rng.normal(0, rules.shape[0] ** -0.5, rules.shape).astype(np.float32)
        other.params = [p.copy() for p in self.params[:-1]] + [weights]

        return other

    def load(self, split, data, *, stream=None):
        table = read_table(self.folder / (split + ".jsonl"), self.columns, self.types, self.definitions,
                           self.state_width, stream=stream, counts=data.counts)
        if stream is None and not np.array_equal([item[2] for item in table], data.counts):
            raise ValueError("Decision sizes do not match entity table")
        self.tables[id(data)] = table

    def release_device(self):
        if self.definitions:
            self.definitions.gpu_matrix = None
            self.definitions.gpu_parts = None

    def release(self):
        self.release_device()
        self.tables.clear()

    def project(self, data, batch, *, evaluating=False, extra=None):
        if self.action_method:
            raise ValueError("Action attention requires the full policy projection")
        offsets, backward, _ = self.project_policy(data, batch, evaluating=evaluating, extra=extra)
        return offsets, backward

    def batch_items(self, data, batch, extra=None):
        items = [self.tables[id(data)][i] for i in batch]
        if extra is not None:
            human, indices, _ = extra
            items.extend(self.tables[id(human)][i] for i in indices)
        return items

    def project_policy(self, data, batch, *, evaluating=False, extra=None):
        items = self.batch_items(data, batch, extra)
        x = np.concatenate([item[0] for item in items])
        # Keep equal ability/target rows identical across BLAS tail blocks.
        # first_maximum compares the rounded offsets when breaking action ties.
        if evaluating:
            x = x.astype(np.float64)
        pooling = (*self.params[self.pool_start:self.base_count], self.heads) if self.e12 else None
        lengths, gather, scatter = readout([item[:3] for item in items], self.shared, self.width, pooling)
        embed, projection, *block = self.params[:self.first_end]
        projected = x @ embed
        if self.definitions:
            rules, rule_backward = self.definitions.project(self.params[-1], items)
            projected += rules
        if self.state_width:
            local, state_backward = observation.project(self.params[-2], items)
            projected += local
        hidden = np.maximum(projected, 0)
        tokens = hidden
        if self.method == ATTENTION:
            edges = [item[3] for item in items] if self.types else None
            tokens, back = attention(hidden, lengths, block, edges)
            if self.e12:
                tokens, second_back = attention(tokens, lengths, self.params[self.first_end:self.pool_start], edges)
        elif self.method == TOKEN_MLP:
            tokens, back = token_mlp(hidden, lengths, block)
        values = gather(tokens)
        mixer = None
        if self.action_method:
            memory = (tokens, lengths) if self.action_method == CROSS else None
            mixer = ActionAttention(self.params[self.base_count:self.action_end], memory, self.heads)

        def backward(delta):
            dh = scatter(delta @ projection.T)
            if self.e12:
                dh, pool_grads = dh
            if mixer and mixer.memory_grad is not None:
                dh += mixer.memory_grad
            if self.e12:
                dh, second_grads = second_back(dh)
            dh, grads = back(dh) if block else (dh, [])
            if self.e12:
                grads.extend(second_grads)
                grads.extend(pool_grads)
            if mixer:
                if mixer.grads is None:
                    raise ValueError("Missing action attention gradients")
                grads.extend(mixer.grads)
            upstream = dh * (hidden > 0)
            if self.state_width:
                grads.append(state_backward(upstream))
            if self.definitions:
                grads.append(rule_backward(upstream))
            return [x.T @ upstream, values.T @ delta, *grads]

        return (values @ projection).astype(np.float32, copy=False), backward, mixer

    def export(self):
        matrix_count = self.first_end - int(bool(self.types))
        spec = dict(method=self.method, columns=self.columns, width=self.width, heads=self.heads, epsilon=EPSILON,
                    matrices=[p.T.ravel().tolist() for p in self.params[:matrix_count]])
        if self.types:
            spec["relations"] = dict(types=self.types, weights=self.params[matrix_count].ravel().tolist())
        if self.e12:
            export_e12(spec, self.params[self.first_end:self.base_count])
        if self.action_method:
            spec["actions"] = dict(method=self.action_method,
                                   matrices=[p.T.ravel().tolist() for p in self.params[self.base_count:self.action_end]])
        if self.definitions:
            spec["definitions"] = self.definitions.export(self.params[-1])
        if self.state_width:
            spec["observation"] = dict(self.observation, weights=self.params[-2].ravel().tolist())
        return spec
