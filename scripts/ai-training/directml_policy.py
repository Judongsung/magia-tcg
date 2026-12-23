"""Optional Radeon training backend for mean-pooled entity policies.

Keep the existing data, optimizer, validation and export paths. Pad only a small
group of decisions at a time, accumulating gradients for one optimizer step.
"""

import numpy as np
import immediate_loss

import auxiliary
import observation
import zone_pooling
from entity_encoder import EPSILON, ROLES

MICRO_BATCH = 32
MASK = -1e4
FIRST_BLOCK = 2  # embedding and projection
BLOCK_WEIGHTS = 4  # QKV, output, expand, shrink
SECOND_BLOCK = FIRST_BLOCK + BLOCK_WEIGHTS + 1  # per-head relation weights
ZONE_POOL = SECOND_BLOCK + BLOCK_WEIGHTS + 1


def open_device():
    try:
        import torch
        import torch_directml as dml
    except ImportError as exc:
        raise RuntimeError("DirectML training requires a Python environment with torch-directml") from exc
    if not dml.device_count():
        raise RuntimeError("DirectML found no GPU")
    torch.set_num_threads(1)
    adapter = dml.default_device()
    return dml.device(adapter), dml.device_name(adapter).rstrip("\0")


def pack_relations(items, ids, slots, types):
    """One row per connected pair. Coalesce parallel edges before the GPU scatter."""
    pairs = [items[i][3] for i in ids]
    rows = np.repeat(np.arange(len(ids), dtype=np.int64), [len(p) for p in pairs])
    if not len(rows):
        return ()
    source, target, kind = np.concatenate(pairs).T
    positions, inverse = np.unique((rows * slots + source) * slots + target, return_inverse=True)
    counts = np.zeros((len(positions), types), np.float32)
    np.add.at(counts, (inverse, kind), 1)

    return positions, counts


def pack(items, shared, types, x, starts, correct, weights, ids):
    counts = np.array([items[i][2] for i in ids])
    lengths = np.array([len(items[i][0]) for i in ids])
    size, slots, moves = len(ids), int(lengths.max()), int(counts.max())
    valid = np.arange(slots) < lengths[:, None]
    legal = np.arange(moves) < counts[:, None]
    tokens = np.zeros((size, slots, items[0][0].shape[1]), np.float32)
    refs = np.zeros((size, shared + ROLES * moves, slots), np.float32)
    links = pack_relations(items, ids, slots, types) if types else None
    inputs = np.zeros((size, moves, x.shape[1]), np.float32)
    targets = np.zeros((size, moves), np.float32)
    targets[np.arange(size), correct[ids] - starts[ids]] = weights[ids]
    for row, i in enumerate(ids):
        values, edges, n = items[i][:3]
        tokens[row, :len(values)] = values
        inputs[row, :n] = x[starts[i]:starts[i] + n]
        groups, indices, scales = edges.T
        np.add.at(refs[row], (groups.astype(int), indices.astype(int)), scales)
    return (tokens, (~valid).astype(np.float32)[:, None, None, :] * MASK, refs, links, inputs,
            (legal / counts[:, None]).astype(np.float32)[:, :, None], (~legal).astype(np.float32) * MASK, targets)


def upload(packed, device):
    import torch

    def move(value):
        if value is None:
            return None
        if isinstance(value, tuple):
            return tuple(move(a) for a in value)
        return torch.from_numpy(value).to(device)

    return tuple(move(value) for value in packed)


def relation_bias(links, weights, tokens):
    if not links:
        # A batch without edges must still give the relation weights a zero gradient.
        zero = weights.sum(dim=0) * 0
        return zero.expand(len(tokens), 1, 1, -1)
    positions, counts = links
    batch, slots = tokens.shape[:2]
    values = counts @ weights
    bias = values.new_zeros((batch * slots * slots, values.shape[1]))
    bias.scatter_(0, positions[:, None].expand_as(values), values)

    return bias.reshape(batch, slots, slots, -1)


def normalize(x):
    import torch
    centered = x - x.mean(dim=-1, keepdim=True)
    return centered * torch.rsqrt((centered * centered).mean(dim=-1, keepdim=True) + EPSILON)


def _project(x, weights):
    """The leading dimension stores complete microbatches in model order."""
    if weights.ndim == 2:
        return x @ weights
    import torch
    models, inputs, outputs = weights.shape
    return torch.bmm(x.reshape(models, -1, inputs), weights).reshape(*x.shape[:-1], outputs)


def _attention(h, invalid, bias, block, heads):
    import torch
    qkv, out, expand, shrink = block
    batch, slots, width = h.shape
    depth = width // heads
    q, k, v = _project(normalize(h), qkv).reshape(batch, slots, 3, heads, depth).permute(2, 0, 3, 1, 4).unbind(0)
    scores = (q @ k.transpose(-1, -2)) * (depth ** -0.5)
    if bias is not None:
        scores = scores + bias.permute(0, 3, 1, 2)
    attention = torch.softmax(scores + invalid, dim=-1)
    mixed = (attention @ v).transpose(1, 2).reshape(batch, slots, width)
    h = h + _project(mixed, out)
    return h + _project(torch.relu(_project(normalize(h), expand)), shrink)


def _readout(h, refs, project, shared, heads, pooling):
    batch, _, width = h.shape
    pooled = refs @ h
    zones = pooled[:, :shared]
    if pooling:
        queries, output = pooling
        features = zone_pooling.device_features(h, normalize(h), refs[:, :shared], zones, queries, heads)
        zones = zones + _project(features, output)
    zones = zones.reshape(batch, 1, shared * width)
    roles = pooled[:, shared:].reshape(batch, -1, ROLES * width)
    offsets = _project(zones, project[..., :shared * width, :]) + _project(roles, project[..., shared * width:, :])
    return offsets, h, zones[:, 0]


def encode_objects(tensors, encoder, heads, shared, definition_offsets=None):
    import torch
    tokens, invalid, refs, links = tensors[:4]
    projected = tokens @ encoder[0]
    if definition_offsets is not None:
        projected = projected + definition_offsets
    hidden = torch.relu(projected)
    for start in block_starts(encoder):
        end = start + BLOCK_WEIGHTS
        bias = relation_bias(links, encoder[end], tokens) if links is not None else None
        hidden = _attention(hidden, invalid, bias, encoder[start:end], heads)
    return _readout(hidden, refs, encoder[1], shared, heads, encoder[ZONE_POOL:])


def block_starts(encoder):
    # Embedding and readout precede each group of QKV, out, expansion, shrink and edge weights.
    return (FIRST_BLOCK, SECOND_BLOCK) if len(encoder) >= ZONE_POOL else (FIRST_BLOCK,)


def encode_pair(tensors, encoders, heads, shared, offsets):
    """Project shared inputs once, then use independent weights in parallel GPU batches."""
    import torch
    tokens, invalid, refs, links = tensors[:4]

    def parallel(result):
        return torch.cat(result.chunk(2, dim=-1), dim=0)

    h = torch.relu(parallel(tokens @ torch.cat([e[0] for e in encoders], dim=1)) + torch.cat(offsets))
    invalid = invalid.repeat(2, 1, 1, 1)
    for start in block_starts(encoders[0]):
        end = start + BLOCK_WEIGHTS
        block = [torch.stack([e[i] for e in encoders]) for i in range(start, end)]
        bias = None
        if links is not None:
            weights = torch.cat([e[end] for e in encoders], dim=1)
            bias = parallel(relation_bias(links, weights, tokens))
        h = _attention(h, invalid, bias, block, heads)
    project = torch.stack([e[1] for e in encoders])
    pooling = [torch.stack([e[i] for e in encoders]) for i in range(ZONE_POOL, len(encoders[0]))]
    pooled, hidden, _ = _readout(h, refs.repeat(2, 1, 1), project, shared, heads, pooling)

    return zip(pooled.chunk(2), hidden.chunk(2), strict=True)


def action_scores(policy, inputs, mean, offsets):
    import torch
    w1, b1, w2, b2, w3, b3, context = policy
    hidden = torch.relu(inputs @ w1 + b1 + offsets)
    pooled_hidden = (hidden * mean).sum(dim=1, keepdim=True)
    z = torch.relu(hidden @ w2 + b2 + pooled_hidden @ context)
    logits = (z @ w3 + b3).squeeze(-1)
    return logits, z, pooled_hidden[:, 0]


def policy_outputs(tensors, policy, encoder, heads, shared, definition_offsets=None):
    offsets, h, zones = encode_objects(tensors, encoder, heads, shared, definition_offsets)
    logits, z, pooled_hidden = action_scores(policy, tensors[4], tensors[5], offsets)
    return logits, z, h, pooled_hidden, zones


def policy_loss(logits, tensors, comparison):
    import torch
    illegal, targets = tensors[-2:]
    loss = -(torch.log_softmax(logits + illegal, dim=-1) * targets).sum()
    if comparison is not None:
        loss = loss + immediate_loss.penalty(logits, comparison)
    return loss


def forward(tensors, policy, encoder, heads, shared, definition_offsets=None, comparison=None):
    logits, z, h, _, _ = policy_outputs(tensors, policy, encoder, heads, shared, definition_offsets)
    return policy_loss(logits, tensors, comparison), z, h


class _Update:
    """One model's differentiable parameters, including its own sparse gradients."""

    def __init__(self, tensor, params, encoder, head, forecast):
        import torch
        self.tensor = tensor
        self.forecast = forecast
        self.values = [*params, *encoder.params]
        self.head_index = len(self.values)
        if head is not None:
            self.values.append(head)
        if forecast is not None:
            self.values.extend(forecast.params)
        # DirectML lacks index_add. Accumulate only the active vocabulary rows on the host.
        self.staged = []
        self.sparse = {}
        if encoder.state_width:
            self.sparse[self.head_index - 2] = np.zeros_like(encoder.params[-2])
        if forecast is not None and forecast.state_width:
            self.sparse[len(self.values) - 5] = np.zeros_like(forecast.params[-5])
        self.variables = [i if i in self.sparse else tensor(v).requires_grad_() for i, v in enumerate(self.values)]
        self.policy = self.variables[:len(params)]
        self.objects = self.variables[len(params):self.head_index]
        self.blocks = self.objects[:encoder.base_count]
        rules = encoder.definitions
        self.lookup = None
        if rules:
            if rules.gpu_matrix is None or rules.gpu_matrix.device != self.objects[-1].device:
                rules.gpu_matrix = tensor(rules.matrix)
                if rules.parts is not None:
                    rules.gpu_parts = tensor(rules.parts)
            hidden = torch.tanh(rules.gpu_parts @ self.objects[-1]) if rules.gpu_parts is not None else self.objects[-1]
            self.projected = rules.gpu_matrix @ hidden
            self.lookup = self.projected.detach().requires_grad_()

    def select(self, index, fields):
        local = self.tensor(self.values[index][fields]).requires_grad_()
        self.staged.append((index, fields, local))
        return local

    def collect(self):
        for index, fields, local in self.staged:
            self.sparse[index][fields] += local.grad.detach().cpu().numpy()
        self.staged.clear()

    def finish(self, isolate_failure):
        if self.lookup is not None:
            self.projected.backward(self.lookup.grad)
        grads = [self.sparse[i] if i in self.sparse else v.grad.detach().cpu().numpy()
                 for i, v in enumerate(self.variables)]
        if not all(np.isfinite(g).all() for g in grads):
            if isolate_failure:
                return None
            raise FloatingPointError("Non-finite DirectML gradient")
        return grads


def gradients(device, params, encoder, items, batch_data, sample=None, head=None, teacher_weights=None,
              forecast=None, batch=None, defeat_labels=None, micro_batch=MICRO_BATCH):
    return model_gradients(device, [(params, encoder, head, forecast)], items, batch_data, sample,
                           teacher_weights, batch, defeat_labels, micro_batch)[0]


def model_gradients(device, models, items, batch_data, sample=None, teacher_weights=None,
                    batch=None, defeat_labels=None, micro_batch=MICRO_BATCH, *, isolate_failures=False):
    """Return gradients per model, with None for a non-finite result only when explicitly isolated."""
    import torch
    x, counts, starts, correct, _, weights = batch_data
    if not np.array_equal([item[2] for item in items], counts):
        raise ValueError("Candidate counts do not match DirectML entity inputs")
    if len(models) not in (1, 2) or micro_batch < 1:
        raise ValueError("Expected one or two models and a positive microbatch")

    def tensor(array):
        return torch.from_numpy(array).to(device) if array is not None else None

    _, encoder, head, forecast = models[0]
    # Imitation rows are teacher first, human second. Simulator labels and
    # their original weights are indexed only within the teacher prefix.
    if batch is None and (defeat_labels or forecast is not None):
        raise ValueError("Simulator labels require teacher decision indices")
    if head is not None and (sample is None or teacher_weights is None):
        raise ValueError("Auxiliary training requires teacher labels and weights")
    teacher_rows = batch if batch is not None else teacher_weights
    teacher_count = len(counts) if teacher_rows is None else len(teacher_rows)
    if not 0 < teacher_count <= len(counts) or (teacher_weights is not None and len(teacher_weights) != teacher_count):
        raise ValueError("Teacher batch and weights disagree with DirectML inputs")
    supervision = weights[:teacher_count] if teacher_weights is None else teacher_weights / teacher_count
    rules = encoder.definitions
    paired = len(models) == 2
    if paired:
        _, other, other_head, other_forecast = models[1]
        if (not rules or rules.parts is None or not other.definitions or other.definitions.parts is None
                or other.tables is not encoder.tables or len(rules.matrix) != len(other.definitions.matrix)):
            raise ValueError("Parallel training requires a shared E11 table")
        fields = ("width", "heads", "shared", "state_width", "types", "e12")
        if (any(getattr(encoder, key) != getattr(other, key) for key in fields)
                or np.shape(head) != np.shape(other_head)
                or (forecast is None) != (other_forecast is None)):
            raise ValueError("Incompatible parallel model layouts")
    updates = [_Update(tensor, *model) for model in models]
    if head is not None:
        indices, sizes, labels, valid = sample
        aux = np.zeros((len(x), head.shape[1]), np.float32)
        aux[indices] = labels
        divisor = np.zeros(len(x), np.float32)
        divisor[indices] = np.repeat(1 / sizes, sizes)
        scales = np.zeros(len(x), np.float32)
        scales[indices] = np.repeat(teacher_weights[valid] / sizes, sizes) / (len(teacher_weights) * head.shape[1])

    if rules and rules.parts is not None:
        order = np.lexsort((counts, [len(item[0]) for item in items]))
    else:
        order = np.argsort(counts, kind="stable")

    def micro_step(ids, teacher):
        packed = pack(items, encoder.shared, len(encoder.types), x, starts, correct, weights, ids)
        comparison = None
        if teacher and defeat_labels:
            masks = immediate_loss.pack(defeat_labels, batch[ids], packed[-1], MASK, supervision[ids])
            if masks is not None:
                comparison = tuple(tensor(t) for t in masks)
        tensors = upload(packed, device)
        offsets = [None] * len(updates)
        if rules:
            indices = np.zeros((*packed[0].shape[:2], len(rules.matrix)), np.float32)
            for row, i in enumerate(ids):
                keys = items[i][4]
                indices[row, np.arange(len(keys)), keys] = 1
            lookup = tensor(indices)
            offsets = [lookup @ u.lookup for u in updates]
        if encoder.state_width:
            matrix, fields = observation.pack([items[i] for i in ids], packed[0].shape[1])
            state = tensor(matrix)
            for i, u in enumerate(updates):
                local = state @ u.select(u.head_index - 2, fields)
                offsets[i] = offsets[i] + local.reshape(offsets[i].shape)
        if paired:
            encoded = encode_pair(tensors, [u.blocks for u in updates], encoder.heads, encoder.shared, offsets)
        else:
            encoded = [encode_objects(tensors, updates[0].blocks, encoder.heads, encoder.shared, offsets[0])[:2]]
        if teacher and head is not None:
            active = np.arange(packed[-1].shape[1]) < counts[ids, None]
            rows = np.where(active, starts[ids, None] + np.arange(active.shape[1]), 0)
            targets = tensor(aux[rows])
            center_weights = tensor((divisor[rows] * active)[:, :, None])
            loss_weights = tensor((scales[rows] * active)[:, :, None])

        # Summing independent losses preserves the learning rate of each model.
        loss = 0
        for u, (features, h) in zip(updates, encoded, strict=True):
            logits, z, _ = action_scores(u.policy, tensors[4], tensors[5], features)
            loss = loss + policy_loss(logits, tensors, comparison)
            if teacher and head is not None:
                residual = z @ u.variables[u.head_index] - targets
                delta = residual - (residual * center_weights).sum(dim=1, keepdim=True)
                loss = loss + auxiliary.WEIGHT * .5 * (delta * delta * loss_weights).sum()
            if teacher and u.forecast is not None:
                roles = packed[2][:, encoder.shared:]
                params = u.variables[-len(u.forecast.params):]
                loss = loss + u.forecast.loss(z, h, roles, params, batch[ids], supervision[ids], tensor, u.select)
        loss.backward()
        for u in updates:
            u.collect()

    # Drop the previous microbatch's GPU tensors before packing the next one.
    for teacher, indices in ((True, order[order < teacher_count]), (False, order[order >= teacher_count])):
        for start in range(0, len(indices), micro_batch):
            micro_step(indices[start:start + micro_batch], teacher)

    return [u.finish(isolate_failures) for u in updates]
