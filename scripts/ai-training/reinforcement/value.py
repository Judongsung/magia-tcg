"""Fit a training-only critic with the actor and representation frozen."""

import hashlib
import json
import sys
from pathlib import Path

import numpy as np
import torch

from critic_checkpoint import load_critic, save_critic
from parity import TOLERANCE, gpu
from value_data import SPLITS, TEST, TRAIN, VALIDATION, combine, extract_block
from network import Adam, ModelSpec, forward, initialize, sigmoid
from samples import CLIP, column_scaler, normalize

SEED = 62031
MODEL = ModelSpec("ppo-value", (128, 64), 0.0003)
EPOCHS = 20
PATIENCE = 4
BATCH = 256
CLIP_NORM = 0.5
WARMUP_TURNS = 10
MIN_VARIANCE = 0.15
PROBABILITY_BINS = 10


def calibration(outcomes, weights, logits):
    probability = sigmoid(logits)
    actual = (outcomes + 1) / 2
    bins = np.minimum((probability * PROBABILITY_BINS).astype(int), PROBABILITY_BINS - 1)
    signed = np.bincount(bins, weights=weights * (probability - actual))

    return dict(ece=float(np.sum(np.abs(signed)) / np.sum(weights)),
                brier=float(np.average((probability - actual) ** 2, weights=weights)),
                probability=float(np.average(probability, weights=weights)),
                observed=float(np.average(actual, weights=weights)))


def critic_logits(tensors, x, device, dropout=0., noise=None):
    hidden = torch.from_numpy(x).to(device)
    for i in range(0, len(tensors) - 2, 2):
        hidden = torch.relu(hidden @ tensors[i] + tensors[i + 1])
        if dropout:
            mask = (noise.random(tuple(hidden.shape), dtype=np.float32) >= dropout).astype(np.float32)
            hidden = hidden * torch.from_numpy(mask / (1 - dropout)).to(device)

    return (hidden @ tensors[-2] + tensors[-1]).squeeze(-1)


def gradients(params, x, outcomes, weights, device, dropout=0., noise=None):
    tensors = [torch.from_numpy(p).to(device).requires_grad_() for p in params]
    mass = torch.from_numpy(weights).to(device)
    targets = torch.from_numpy((outcomes + 1) / 2).to(device)
    logits = critic_logits(tensors, x, device, dropout, noise)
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


def train_epoch(params, optimizer, training, rng, device, capture=None, *, dropout=0., noise=None):
    weights = training.weights / training.weights.mean()
    order = rng.permutation(len(weights))
    for start in range(0, len(order), BATCH):
        ids = order[start:start + BATCH]
        grads = gradients(params, training.x[ids], training.returns[ids], weights[ids], device, dropout, noise)
        norm = np.sqrt(sum(np.square(g).sum() for g in grads))
        if not np.isfinite(norm):
            raise ValueError("Non-finite critic gradient")
        if norm > CLIP_NORM:
            grads = [g * (CLIP_NORM / norm) for g in grads]
        optimizer.update(params, grads)
        if capture is not None:
            capture(optimizer.step, params)


def fit(training, validation, device, *, capture=None, epochs=EPOCHS, dropout=0.):
    if epochs < 1 or not 0 <= dropout < 1:
        raise ValueError("Invalid critic training settings")
    rng = np.random.default_rng(SEED)
    # A separate stream keeps initialization and shuffle order paired.
    noise = np.random.default_rng(SEED + 1)
    params = initialize(training.x.shape[1], MODEL, rng)
    optimizer = Adam(params, MODEL.rate)
    history = []
    best_loss, best_epoch, best = np.inf, 0, None
    for epoch in range(1, epochs + 1):
        train_epoch(params, optimizer, training, rng, device, capture, dropout=dropout, noise=noise)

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


def fit_critic(folder, output, data, evidence, device, adapter, *, diagnostic_step=None, epochs=EPOCHS,
               dropouts=(0.,), slices=None):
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
            save_critic(output / f"step-{step}.npz", weights, mean, inverse, CLIP)

    if diagnostic_step and len(dropouts) != 1:
        raise ValueError("Step export requires one dropout setting")
    trials = []
    for rate in dropouts:
        print("Dropout", rate, flush=True)
        params, epoch, history = fit(training, data[VALIDATION], device, epochs=epochs, dropout=rate,
                                     capture=capture if diagnostic_step else None)
        trials.append((history[epoch - 1]["loss"], rate, params, epoch, history))
    _, dropout, params, epoch, history = min(trials, key=lambda t: t[0])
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
            scores[name]["calibration"] = calibration(batch.returns, batch.weights, logits)
            if slices:
                groups = scores[name]["groups"] = {}
                for key, mask in slices.items():
                    if mask.any():
                        args = batch.returns[mask], batch.weights[mask], logits[mask]
                        groups[key] = dict(**metrics(*args), **calibration(*args))
            for stage, mask in (("early", batch.turns <= WARMUP_TURNS), ("late", batch.turns > WARMUP_TURNS)):
                if mask.any():
                    scores[name][stage] = metrics(batch.returns[mask], batch.weights[mask], logits[mask])
        print(name, scores[name], flush=True)

    test = scores[TEST]
    ev = test["critic"]["explainedVariance"]
    passed = ev is not None and ev > MIN_VARIANCE and test["critic"]["loss"] < test["constant"]["loss"]
    model = output / "critic.npz"
    save_critic(model, params, mean, inverse, CLIP)
    reloaded, *_ = load_critic(model)
    np.testing.assert_array_equal(forward(params, data[TEST].x)[1], forward(reloaded, data[TEST].x)[1])
    if hashlib.sha256((folder / "policy.json").read_bytes()).hexdigest() != evidence["actor"]:
        raise ValueError("Actor changed during value fitting")

    settings = dict(seed=SEED, hidden=MODEL.hidden, lr=MODEL.rate, batch=BATCH, epochs=epochs, patience=PATIENCE,
                    dropout=dropout,
                    maxGradientNorm=CLIP_NORM, earlyTurns=WARMUP_TURNS, minVariance=MIN_VARIANCE)
    steps = (len(training.weights) + BATCH - 1) // BATCH
    candidates = [dict(dropout=d, loss=loss, epoch=i, history=h) for loss, d, _, i, h in trials]
    report = dict(**evidence, adapter=adapter, settings=settings, bestEpoch=epoch, validation=history, candidates=candidates,
                  stepsPerEpoch=steps, selectedStep=steps * epoch, diagnosticStep=diagnostic_step,
                  scores=scores, passed=passed, critic=hashlib.sha256(model.read_bytes()).hexdigest())
    (output / "report.json").write_text(json.dumps(report, indent=2, allow_nan=False), encoding="utf-8")


if __name__ == "__main__":
    folder, output, *repeats = map(Path, sys.argv[1:])
    device, adapter = gpu.open_device()
    print("Value warm-start", adapter, flush=True)
    blocks = [extract_block(src, device) for src in (folder, *repeats)]
    train_critic(folder, output, blocks, device, adapter)
