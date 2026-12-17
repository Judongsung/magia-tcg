"""Small dense value models for CPU experiments. Output is expected game score."""

from dataclasses import dataclass
from math import cos, pi

import numpy as np

from samples import BLOCK_SIZE, Samples

BATCH_SIZE = 512
PATIENCE = 4
BETA1 = 0.9
BETA2 = 0.999
ADAM_EPSILON = 1e-8
L2 = 0.0001
BINS = 10
SEED = 51021
CALIBRATION_STEPS = 30
CALIBRATION_TOLERANCE = 1e-8


@dataclass(frozen=True)
class ModelSpec:
    name: str
    hidden: tuple[int, ...]
    rate: float


MLP = ModelSpec("mlp", (64, 32), 0.001)
MODELS = (
    ModelSpec("logistic", (), 0.003),
    MLP,
)


def initialize(width: int, spec: ModelSpec, rng: np.random.Generator) -> list[np.ndarray]:
    sizes = (width, *spec.hidden, 1)
    params = []
    for inputs, outputs in zip(sizes, sizes[1:]):
        shape = (inputs, outputs)
        weights = np.zeros(shape, dtype=np.float32)
        if spec.hidden:
            variance = (1 if outputs == 1 else 2) / inputs
            weights[:] = rng.normal(0, variance ** 0.5, size=shape)
        params.extend((weights, np.zeros(outputs, dtype=np.float32)))
    return params


def forward(params, x):
    activations = [x]
    for i in range(0, len(params) - 2, 2):
        hidden = activations[-1] @ params[i] + params[i + 1]
        activations.append(np.maximum(hidden, 0))
    logits = activations[-1] @ params[-2] + params[-1]
    return activations, logits[:, 0]


def sigmoid(logits):
    return 1 / (1 + np.exp(-np.clip(logits, -80, 80)))


def calibrate(train: Samples):
    """Fit a two-parameter logistic baseline on training games only."""
    x = np.column_stack((train.heuristic, np.ones(len(train.y))))
    coeff = np.zeros(2)
    for _ in range(CALIBRATION_STEPS):
        p = sigmoid(x @ coeff)
        gradient = x.T @ ((p - train.y) * train.weights)
        hessian = x.T @ (x * (train.weights * p * (1 - p))[:, None])
        update = np.linalg.solve(hessian, gradient)
        coeff -= update
        if np.max(np.abs(update)) < CALIBRATION_TOLERANCE:
            break
    else:
        raise ValueError("Heuristic calibration did not converge")
    if not np.isfinite(coeff).all() or coeff[0] <= 0:
        raise ValueError("Invalid heuristic calibration")
    return {"scale": float(coeff[0]), "bias": float(coeff[1])}


def gradients(params, x, y, weights, offset=None):
    activations, logits = forward(params, x)
    if offset is not None:
        logits = logits + offset
    delta = ((sigmoid(logits) - y) * weights / len(y))[:, None]
    return backward(params, activations, delta)


def backward(params, activations, delta, decay=L2):
    grads = [None] * len(params)
    for i in range(len(params) - 2, -1, -2):
        inputs = activations[i // 2]
        grads[i] = inputs.T @ delta + decay * params[i]
        grads[i + 1] = delta.sum(axis=0)
        if i:
            delta = (delta @ params[i].T) * (inputs > 0)
    return grads


def predict_logits(params, x):
    return np.concatenate([forward(params, x[start:start + BLOCK_SIZE])[1]
                           for start in range(0, len(x), BLOCK_SIZE)])


def predict_score(params, data: Samples):
    logits = predict_logits(params, data.x)
    return logits if data.offset is None else logits + data.offset


def log_loss(logits, y, weights):
    loss = np.logaddexp(0, logits) - y * logits
    return float(np.average(loss, weights=weights))


def metrics(logits, y, weights):
    probabilities = sigmoid(logits)
    bins = np.minimum((probabilities * BINS).astype(int), BINS - 1)
    calibration = []
    error = 0.0
    for index in range(BINS):
        selected = bins == index
        if not selected.any():
            continue
        w = weights[selected]
        predicted = float(np.average(probabilities[selected], weights=w))
        actual = float(np.average(y[selected], weights=w))
        share = float(w.sum() / weights.sum())
        error += abs(predicted - actual) * share
        calibration.append(dict(bin=index, share=share, predicted=predicted, actual=actual))
    return dict(logLoss=log_loss(logits, y, weights),
                brier=float(np.average((probabilities - y) ** 2, weights=weights)),
                ece=error, calibration=calibration)


class Adam:
    def __init__(self, params, rate, *, weight_decay=0., cosine_steps=None):
        if not np.isfinite(rate) or rate <= 0 or not np.isfinite(weight_decay) or weight_decay < 0:
            raise ValueError("Invalid learning rate or weight decay")
        if cosine_steps is not None and cosine_steps < 1:
            raise ValueError("Cosine schedule requires a positive number of updates")
        self.rate = rate
        self.weight_decay = weight_decay
        self.cosine_steps = cosine_steps
        self.first = [np.zeros_like(p) for p in params]
        self.second = [np.zeros_like(p) for p in params]
        self.step = 0

    def current_rate(self):
        if self.cosine_steps is None or self.cosine_steps == 1:
            return self.rate
        progress = min(1., self.step / (self.cosine_steps - 1))
        return self.rate * (1 + cos(pi * progress)) / 2

    def update(self, params, grads):
        rate = self.current_rate()
        self.step += 1
        for p, grad, m, v in zip(params, grads, self.first, self.second):
            # AdamW decays matrices independently of the moments. Biases are vectors.
            if self.weight_decay and p.ndim > 1:
                p *= 1 - rate * self.weight_decay
            m *= BETA1
            m += (1 - BETA1) * grad
            v *= BETA2
            v += (1 - BETA2) * grad * grad
            p -= rate * (m / (1 - BETA1 ** self.step)) / (np.sqrt(v / (1 - BETA2 ** self.step)) + ADAM_EPSILON)


def fit(train: Samples, validation: Samples, spec: ModelSpec, epochs: int, initial_seed=None):
    rng = np.random.default_rng(SEED)
    # For capacity studies, decouple initialization from the common minibatch order.
    init = rng if initial_seed is None else np.random.default_rng(initial_seed)
    params = initialize(train.x.shape[1], spec, init)
    optimizer = Adam(params, spec.rate)
    best_loss = float("inf")
    best_epoch = 0
    best = None
    history = []
    for epoch in range(1, epochs + 1):
        order = rng.permutation(len(train.y))
        for start in range(0, len(order), BATCH_SIZE):
            batch = order[start:start + BATCH_SIZE]
            offset = None if train.offset is None else train.offset[batch]
            grads = gradients(params, train.x[batch], train.y[batch], train.weights[batch], offset)
            optimizer.update(params, grads)

        logits = predict_score(params, validation)
        loss = log_loss(logits, validation.y, validation.weights)
        if not np.isfinite(loss):
            raise FloatingPointError(f"{spec.name}: non-finite validation loss at epoch {epoch}")
        history.append(loss)
        print(f"{spec.name} epoch {epoch}: validation loss {loss:.6f}", flush=True)
        if loss < best_loss:
            best_loss, best_epoch = loss, epoch
            best = [p.copy() for p in params]
        if epoch - best_epoch >= PATIENCE:
            break

    if best is None:
        raise ValueError("At least one epoch is required")
    return best, best_epoch, history
