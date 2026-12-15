"""Small dense value models for CPU experiments. Output is expected game score."""

from dataclasses import dataclass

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


@dataclass(frozen=True)
class ModelSpec:
    name: str
    hidden: tuple[int, ...]
    rate: float


MODELS = (
    ModelSpec("logistic", (), 0.003),
    ModelSpec("mlp", (64, 32), 0.001),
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


def gradients(params, x, y, weights):
    activations, logits = forward(params, x)
    delta = ((sigmoid(logits) - y) * weights / len(y))[:, None]
    grads = [None] * len(params)
    for i in range(len(params) - 2, -1, -2):
        inputs = activations[i // 2]
        grads[i] = inputs.T @ delta + L2 * params[i]
        grads[i + 1] = delta.sum(axis=0)
        if i:
            delta = (delta @ params[i].T) * (inputs > 0)
    return grads


def predict_logits(params, x):
    return np.concatenate([forward(params, x[start:start + BLOCK_SIZE])[1]
                           for start in range(0, len(x), BLOCK_SIZE)])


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


def fit(train: Samples, validation: Samples, spec: ModelSpec, epochs: int):
    rng = np.random.default_rng(SEED)
    params = initialize(train.x.shape[1], spec, rng)
    first = [np.zeros_like(p) for p in params]
    second = [np.zeros_like(p) for p in params]
    step = 0
    best_loss = float("inf")
    best_epoch = 0
    best = None
    history = []
    for epoch in range(1, epochs + 1):
        order = rng.permutation(len(train.y))
        for start in range(0, len(order), BATCH_SIZE):
            batch = order[start:start + BATCH_SIZE]
            grads = gradients(params, train.x[batch], train.y[batch], train.weights[batch])
            step += 1
            for p, grad, m, v in zip(params, grads, first, second):
                m *= BETA1
                m += (1 - BETA1) * grad
                v *= BETA2
                v += (1 - BETA2) * grad * grad
                p -= spec.rate * (m / (1 - BETA1 ** step)) / (np.sqrt(v / (1 - BETA2 ** step)) + ADAM_EPSILON)

        logits = predict_logits(params, validation.x)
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
