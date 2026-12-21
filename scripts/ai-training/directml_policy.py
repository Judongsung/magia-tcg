"""Optional Radeon training backend for mean-pooled entity policies.

Keep the existing data, optimizer, validation and export paths. Pad only a small
group of decisions at a time, accumulating gradients for one optimizer step.
"""

import numpy as np
import immediate_loss

import auxiliary
import observation
from entity_encoder import EPSILON, ROLES

MICRO_BATCH = 32
MASK = -1e4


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


def pack(items, shared, types, x, starts, correct, weights, ids):
    counts = np.array([items[i][2] for i in ids])
    lengths = np.array([len(items[i][0]) for i in ids])
    size, slots, moves = len(ids), int(lengths.max()), int(counts.max())
    valid = np.arange(slots) < lengths[:, None]
    legal = np.arange(moves) < counts[:, None]
    tokens = np.zeros((size, slots, items[0][0].shape[1]), np.float32)
    refs = np.zeros((size, shared + ROLES * moves, slots), np.float32)
    links = np.zeros((size, slots, slots, types), np.float32) if types else None
    inputs = np.zeros((size, moves, x.shape[1]), np.float32)
    targets = np.zeros((size, moves), np.float32)
    targets[np.arange(size), correct[ids] - starts[ids]] = weights[ids]
    for row, i in enumerate(ids):
        values, edges, n, pairs = items[i][:4]
        tokens[row, :len(values)] = values
        inputs[row, :n] = x[starts[i]:starts[i] + n]
        groups, indices, scales = edges.T
        np.add.at(refs[row], (groups.astype(int), indices.astype(int)), scales)
        if links is not None:
            np.add.at(links[row], tuple(pairs.T), 1)
    return (tokens, (~valid).astype(np.float32)[:, None, None, :] * MASK, refs, links, inputs,
            (legal / counts[:, None]).astype(np.float32)[:, :, None], (~legal).astype(np.float32) * MASK, targets)


def normalize(x):
    import torch
    centered = x - x.mean(dim=-1, keepdim=True)
    return centered * torch.rsqrt((centered * centered).mean(dim=-1, keepdim=True) + EPSILON)


def encode_objects(tensors, encoder, heads, shared, definition_offsets=None):
    import torch
    tokens, invalid, refs, links = tensors[:4]
    embed, project, qkv, out, expand, shrink = encoder[:6]
    projected = tokens @ embed
    if definition_offsets is not None:
        projected = projected + definition_offsets
    h = torch.relu(projected)
    batch, slots, width = h.shape
    depth = width // heads
    q, k, v = (normalize(h) @ qkv).reshape(batch, slots, 3, heads, depth).permute(2, 0, 3, 1, 4).unbind(0)
    scores = (q @ k.transpose(-1, -2)) * (depth ** -0.5)
    if links is not None:
        scores = scores + (links @ encoder[6]).permute(0, 3, 1, 2)
    attention = torch.softmax(scores + invalid, dim=-1)
    h = h + (attention @ v).transpose(1, 2).reshape(batch, slots, width) @ out
    h = h + torch.relu(normalize(h) @ expand) @ shrink
    pooled = refs @ h
    zones = pooled[:, :shared].reshape(batch, 1, shared * width)
    roles = pooled[:, shared:].reshape(batch, -1, ROLES * width)
    offsets = zones @ project[:shared * width] + roles @ project[shared * width:]
    return offsets, h, zones[:, 0]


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


def forward(tensors, policy, encoder, heads, shared, definition_offsets=None, comparison=None):
    import torch
    illegal, targets = tensors[-2:]
    logits, z, h, _, _ = policy_outputs(tensors, policy, encoder, heads, shared, definition_offsets)
    loss = -(torch.log_softmax(logits + illegal, dim=-1) * targets).sum()
    if comparison is not None:
        loss = loss + immediate_loss.penalty(logits, comparison)
    return loss, z, h


def gradients(device, params, encoder, items, batch_data, sample=None, head=None, teacher_weights=None,
              forecast=None, batch=None, defeat_labels=None):
    import torch
    x, counts, starts, correct, _, weights = batch_data
    if not np.array_equal([item[2] for item in items], counts):
        raise ValueError("Candidate counts do not match DirectML entity inputs")
    values = [*params, *encoder.params]
    head_index = len(values)
    if head is not None:
        values.append(head)
    if forecast is not None:
        values.extend(forecast.params)
    # DirectML has no index_add kernel. Stage just the active vocabulary rows
    # and scatter their gradients alongside the existing host optimizer.
    sparse = {}
    if encoder.state_width:
        sparse[head_index - 2] = np.zeros_like(encoder.params[-2])
    if forecast is not None and forecast.state_width:
        sparse[len(values) - 5] = np.zeros_like(forecast.params[-5])
    variables = [i if i in sparse else torch.from_numpy(v).to(device).requires_grad_() for i, v in enumerate(values)]
    policy = variables[:len(params)]
    objects = variables[len(params):len(params) + len(encoder.params)]
    if head is not None:
        indices, sizes, labels, valid = sample
        aux = np.zeros((len(x), head.shape[1]), np.float32)
        aux[indices] = labels
        divisor = np.zeros(len(x), np.float32)
        divisor[indices] = np.repeat(1 / sizes, sizes)
        scales = np.zeros(len(x), np.float32)
        scales[indices] = np.repeat(teacher_weights[valid] / sizes, sizes) / (len(teacher_weights) * head.shape[1])

    def tensor(array):
        return torch.from_numpy(array).to(device) if array is not None else None

    def select(index, fields):
        local = tensor(values[index][fields]).requires_grad_()
        staged.append((index, fields, local))
        return local

    rules = encoder.definitions
    if rules:
        if rules.gpu_matrix is None or rules.gpu_matrix.device != device:
            rules.gpu_matrix = tensor(rules.matrix)
            if rules.parts is not None:
                rules.gpu_parts = tensor(rules.parts)
        # The same projected catalog is shared by every microbatch of one update.
        hidden = torch.tanh(rules.gpu_parts @ objects[-1]) if rules.gpu_parts is not None else objects[-1]
        projected = rules.gpu_matrix @ hidden
        lookup = projected.detach().requires_grad_()

    order = np.argsort(counts, kind="stable")
    for start in range(0, len(order), MICRO_BATCH):
        staged = []
        ids = order[start:start + MICRO_BATCH]
        packed = pack(items, encoder.shared, len(encoder.types), x, starts, correct, weights, ids)
        offsets = None
        if rules:
            indices = np.zeros((*packed[0].shape[:2], len(rules.matrix)), np.float32)
            for row, i in enumerate(ids):
                keys = items[i][4]
                indices[row, np.arange(len(keys)), keys] = 1
            offsets = tensor(indices) @ lookup
        if encoder.state_width:
            matrix, fields = observation.pack([items[i] for i in ids], packed[0].shape[1])
            local = tensor(matrix) @ select(objects[-2], fields)
            offsets = offsets + local.reshape(offsets.shape)
        comparison = None
        if defeat_labels:
            masks = immediate_loss.pack(defeat_labels, batch[ids], packed[-1], MASK)
            if masks is not None:
                comparison = tuple(tensor(t) for t in masks)
        loss, z, h = forward([tensor(t) for t in packed], policy, objects, encoder.heads, encoder.shared, offsets, comparison)
        if head is not None:
            slots = np.arange(z.shape[1])
            active = slots < counts[ids, None]
            rows = np.where(active, starts[ids, None] + slots, 0)
            residual = z @ variables[head_index] - tensor(aux[rows])
            center = (residual * tensor((divisor[rows] * active)[:, :, None])).sum(dim=1, keepdim=True)
            delta = residual - center
            loss = loss + auxiliary.WEIGHT * .5 * (delta * delta * tensor((scales[rows] * active)[:, :, None])).sum()
        if forecast is not None:
            roles = packed[2][:, encoder.shared:]
            loss = loss + forecast.loss(z, h, roles, variables[-len(forecast.params):], batch[ids], weights[ids], tensor, select)
        loss.backward()
        for index, fields, local in staged:
            sparse[index][fields] += local.grad.detach().cpu().numpy()
    if rules:
        projected.backward(lookup.grad)
    grads = [sparse[i] if i in sparse else v.grad.detach().cpu().numpy() for i, v in enumerate(variables)]
    if not all(np.isfinite(g).all() for g in grads):
        raise FloatingPointError("Non-finite DirectML gradient")
    return grads
