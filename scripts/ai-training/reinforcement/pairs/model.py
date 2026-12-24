"""Fit the logged-action baseline and a small antisymmetric policy correction."""
import numpy as np
import torch

from network import Adam, ModelSpec, forward, initialize, sigmoid
from parity import TOLERANCE
from samples import CLIP, column_scaler
from value import BATCH, CLIP_NORM, SEED, critic_logits, train_epoch
from value_data import Samples
from pairs.estimate import residual_error

FOLDS = 4
BASELINE = ModelSpec("outcome", (64,), .0005)
BASELINE_EPOCHS = 2
HEAD = ModelSpec("pair", (32,), .0003)
EPOCHS = 8
PATIENCE = 3
WEIGHT_DECAY = .01


def scaling(x):
    return column_scaler(x, np.ones(len(x), np.float32))


def transform(x, scaler):
    mean, inverse = scaler

    return np.clip((x - mean) * inverse, -CLIP, CLIP)


def folds(train, seeds):
    order = np.random.default_rng(SEED).permutation(np.unique(seeds[train]))
    if len(order) < FOLDS:
        raise ValueError("Too few training fixtures for cross-fitting")
    for group in np.array_split(order, FOLDS):
        held = train & np.isin(seeds, group)
        yield train & ~held, held


def predict_baseline(states, outcome, seeds, train, device):
    # Fit the state-only prediction without using the observed action as input.
    # The held fold never contributes its outcomes, normalization or gradients.
    prediction = np.full(len(outcome), np.nan, np.float32)
    partitions = [*folds(train, seeds), (train, ~train)]
    for i, (fit, held) in enumerate(partitions):
        scaler = scaling(states[fit])
        x = transform(states[fit], scaler)
        data = Samples(x, 2 * outcome[fit] - 1, np.ones(len(x), np.float32), seeds[fit], np.zeros(len(x)))
        rng = np.random.default_rng(SEED)
        params = initialize(x.shape[1], BASELINE, rng)
        optimizer = Adam(params, BASELINE.rate)
        for _ in range(BASELINE_EPOCHS):
            train_epoch(params, optimizer, data, rng, device)
        logits = forward(params, transform(states[held], scaler))[1]
        prediction[held] = sigmoid(logits)
        print(f"State baseline {i+1}/{len(partitions)} from {len(x)} examples", flush=True)
    if not np.isfinite(prediction).all():
        raise ValueError("Missing held-out outcome predictions")

    return prediction


def arm_inputs(states, arms, ids, scaler):
    context = np.broadcast_to(states[ids, None, :], (len(ids), 2, states.shape[1]))
    x = np.concatenate((context, arms[ids]), axis=2)

    return transform(x.reshape(2 * len(ids), -1), scaler)


def cpu_gap(params, x):
    scores = sigmoid(forward(params, x)[1]).reshape(-1, 2)

    return scores[:, 1] - scores[:, 0]


def device_gap(tensors, x, device):
    scores = torch.sigmoid(critic_logits(tensors, x, device)).reshape(-1, 2)

    return scores[:, 1] - scores[:, 0]


def predict(params, states, arms, ids, scaler, device):
    tensors = [torch.from_numpy(p).to(device) for p in params]
    predictions, max_error = [], 0.
    for start in range(0, len(ids), BATCH):
        x = arm_inputs(states, arms, ids[start:start + BATCH], scaler)
        cpu = cpu_gap(params, x)
        gpu = device_gap(tensors, x, device).cpu().numpy()
        error = float(np.max(np.abs(gpu - cpu)))
        if not error < TOLERANCE:
            raise ValueError(f"CPU/GPU gap mismatch: {error}")
        max_error = max(max_error, error)
        predictions.append(cpu)

    return np.concatenate(predictions), max_error


def gradients(params, x, centered, residual, device):
    tensors = [torch.from_numpy(p).to(device).requires_grad_() for p in params]
    gap = device_gap(tensors, x, device)
    error = torch.from_numpy(residual).to(device) - torch.from_numpy(centered).to(device) * gap
    error.square().mean().backward()
    grads = [p.grad.detach().cpu().numpy() for p in tensors]
    norm = np.sqrt(sum(np.square(g).sum() for g in grads))
    if not np.isfinite(norm):
        raise ValueError("Nonfinite pair gradient")

    return [g * (CLIP_NORM / norm) for g in grads] if norm > CLIP_NORM else grads


def fit_gap(states, arms, outcome, baseline, choice, probability, train, valid, device):
    ids = np.flatnonzero(train)
    check = np.flatnonzero(valid)
    # Scale both arms together. The order alone cannot change the learned feature scale.
    mean, inverse = scaling(states[ids])
    amean, ainverse = scaling(arms[ids].reshape(-1, arms.shape[-1]))
    scaler = np.concatenate((mean, amean)), np.concatenate((inverse, ainverse))
    rng = np.random.default_rng(SEED)
    params = initialize(len(scaler[0]), HEAD, rng)
    params[-2].fill(0.)  # identical arm scores until the first update
    optimizer = Adam(params, HEAD.rate, weight_decay=WEIGHT_DECAY)
    centered = (choice - probability).astype(np.float32)
    residual = (outcome - baseline).astype(np.float32)
    history = []
    best, minimum, selected = None, np.inf, 0
    for epoch in range(1, EPOCHS + 1):
        order = rng.permutation(ids)
        for start in range(0, len(ids), BATCH):
            batch = order[start:start + BATCH]
            x = arm_inputs(states, arms, batch, scaler)
            optimizer.update(params, gradients(params, x, centered[batch], residual[batch], device))
        gap, error = predict(params, states, arms, check, scaler, device)
        loss = residual_error(outcome[check], baseline[check], choice[check], probability[check], gap)
        score = float(np.mean(np.square(loss)))
        history.append(dict(epoch=epoch, loss=score, maxError=error))
        print(f"Epoch {epoch} validation residual MSE {score:.8f}", flush=True)
        if score < minimum:
            best, minimum, selected = [p.copy() for p in params], score, epoch
        if epoch - selected >= PATIENCE:
            break
    if best is None:
        raise ValueError("No finite validation result")

    return best, scaler, selected, history
