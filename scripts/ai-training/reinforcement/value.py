"""Fit a training-only critic with E9's actor and representation frozen."""

import hashlib
import json
import sys
from pathlib import Path

import numpy as np
import torch

from parity import TOLERANCE, gpu
from value_data import SPLITS, TEST, TRAIN, VALIDATION, combine, extract_block
from network import Adam, ModelSpec, forward, initialize, sigmoid
from samples import CLIP, column_scaler, normalize

SEED = 62031
MODEL = ModelSpec("ppo-value", (32,), 0.0003)
EPOCHS = 20
PATIENCE = 4
BATCH = 256
CLIP_NORM = 0.5
WARMUP_TURNS = 10
MIN_VARIANCE = 0.15


def critic_logits(tensors, x, device):
    w, b, out, bias = tensors
    inputs = torch.from_numpy(x).to(device)

    return (torch.relu(inputs @ w + b) @ out + bias).squeeze(-1)


def gradients(params, x, outcomes, weights, device):
    tensors = [torch.from_numpy(p).to(device).requires_grad_() for p in params]
    mass = torch.from_numpy(weights).to(device)
    targets = torch.from_numpy((outcomes + 1) / 2).to(device)
    logits = critic_logits(tensors, x, device)
    logp = torch.log_softmax(torch.stack((torch.zeros_like(logits), logits), dim=1), dim=1)
    loss = -(mass * ((1 - targets) * logp[:, 0] + targets * logp[:, 1])).mean()
    loss.backward()

    return [t.grad.detach().cpu().numpy() for t in tensors]


def metrics(outcomes, weights, logits):
    values = 2 * sigmoid(logits) - 1
    error = outcomes - values

    def average(x):
        return float(np.average(x, weights=weights))

    def variance(x):
        return average((x - average(x)) ** 2)

    var = variance(outcomes)
    loss = np.logaddexp(0., logits) - (outcomes + 1) * logits / 2
    return dict(decisions=len(logits), loss=average(loss), mse=average(error ** 2),
                explainedVariance=1 - variance(error) / var if var else None,
                bias=average(values) - average(outcomes))


def train_epoch(params, optimizer, training, rng, device, capture=None):
    weights = training.weights / training.weights.mean()
    order = rng.permutation(len(weights))
    for start in range(0, len(order), BATCH):
        ids = order[start:start + BATCH]
        grads = gradients(params, training.x[ids], training.returns[ids], weights[ids], device)
        norm = np.sqrt(sum(np.square(g).sum() for g in grads))
        if not np.isfinite(norm):
            raise ValueError("Non-finite critic gradient")
        if norm > CLIP_NORM:
            grads = [g * (CLIP_NORM / norm) for g in grads]
        optimizer.update(params, grads)
        if capture is not None:
            capture(optimizer.step, params)


def fit(training, validation, device, *, capture=None):
    rng = np.random.default_rng(SEED)
    params = initialize(training.x.shape[1], MODEL, rng)
    optimizer = Adam(params, MODEL.rate)
    history = []
    best_loss, best_epoch, best = np.inf, 0, None
    for epoch in range(1, EPOCHS + 1):
        train_epoch(params, optimizer, training, rng, device, capture)

        logits = forward(params, validation.x)[1]
        score = metrics(validation.returns, validation.weights, logits)
        history.append(score)
        print("Epoch", epoch, "validation loss", score["loss"], flush=True)
        if score["loss"] < best_loss:
            best_loss, best_epoch = score["loss"], epoch
            best = [p.copy() for p in params]
        if epoch - best_epoch >= PATIENCE:
            break
    if best is None:
        raise ValueError("No finite validation loss")

    return best, best_epoch, history


def train_critic(folder, output, blocks, device, adapter, *, diagnostic_step=None):
    data, evidence = combine(blocks)
    fit_critic(folder, output, data, evidence, device, adapter, diagnostic_step=diagnostic_step)


def fit_critic(folder, output, data, evidence, device, adapter, *, diagnostic_step=None):
    output.mkdir()
    training = data[TRAIN]
    mean, inverse = column_scaler(training.x, training.weights)
    for batch in data.values():
        normalize(batch, mean, inverse)

    base = np.average(training.returns, weights=training.weights)
    if not -1 < base < 1:
        raise ValueError("Cannot fit a finite constant logit from one-sided training results")
    def capture(step, weights):
        if step == diagnostic_step:
            np.savez(output / f"step-{step}.npz", mean=mean, inverse=inverse, clip=CLIP,
                     w1=weights[0], b1=weights[1], w2=weights[2], b2=weights[3])

    params, epoch, history = fit(training, data[VALIDATION], device,
                                 capture=capture if diagnostic_step else None)
    constant = np.log((1 + base) / (1 - base))
    tensors = [torch.from_numpy(p).to(device) for p in params]
    scores = {}
    for name in SPLITS:
        batch = data[name]
        logits = forward(params, batch.x)[1]
        device_logits = critic_logits(tensors, batch.x, device).cpu().numpy()
        error = float(np.max(np.abs(device_logits - logits)))
        if not error < TOLERANCE:
            raise ValueError(f"Critic logits disagree on {name}: {error}")
        scores[name] = dict(pairs=len(np.unique(batch.seeds)), maxCriticLogitError=error,
                            constant=metrics(batch.returns, batch.weights, np.full_like(logits, constant)),
                            critic=metrics(batch.returns, batch.weights, logits))
        if name == TEST:
            for stage, mask in (("early", batch.turns <= WARMUP_TURNS), ("late", batch.turns > WARMUP_TURNS)):
                if mask.any():
                    scores[name][stage] = metrics(batch.returns[mask], batch.weights[mask], logits[mask])
        print(name, scores[name], flush=True)

    test = scores[TEST]
    ev = test["critic"]["explainedVariance"]
    passed = ev is not None and ev > MIN_VARIANCE and test["critic"]["loss"] < test["constant"]["loss"]
    model = output / "critic.npz"
    np.savez(model, mean=mean, inverse=inverse, clip=CLIP, w1=params[0], b1=params[1], w2=params[2], b2=params[3])
    with np.load(model) as saved:
        reloaded = [saved[k] for k in ("w1", "b1", "w2", "b2")]
        np.testing.assert_array_equal(forward(params, data[TEST].x)[1], forward(reloaded, data[TEST].x)[1])
    if hashlib.sha256((folder / "policy.json").read_bytes()).hexdigest() != evidence["actor"]:
        raise ValueError("Actor changed during value fitting")

    settings = dict(seed=SEED, hidden=MODEL.hidden, lr=MODEL.rate, batch=BATCH, epochs=EPOCHS, patience=PATIENCE,
                    maxGradientNorm=CLIP_NORM, earlyTurns=WARMUP_TURNS, minVariance=MIN_VARIANCE)
    steps = (len(training.weights) + BATCH - 1) // BATCH
    report = dict(**evidence, adapter=adapter, settings=settings, bestEpoch=epoch, validation=history,
                  stepsPerEpoch=steps, selectedStep=steps * epoch, diagnosticStep=diagnostic_step,
                  scores=scores, passed=passed, critic=hashlib.sha256(model.read_bytes()).hexdigest())
    (output / "report.json").write_text(json.dumps(report, indent=2, allow_nan=False), encoding="utf-8")


if __name__ == "__main__":
    folder, output, *repeats = map(Path, sys.argv[1:])
    device, adapter = gpu.open_device()
    print("Value warm-start", adapter, flush=True)
    blocks = [extract_block(src, device) for src in (folder, *repeats)]
    train_critic(folder, output, blocks, device, adapter)
