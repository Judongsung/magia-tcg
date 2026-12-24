"""Shared on-policy training and checkpoint validation."""

import json

import numpy as np

from actor_data import collect, sha
from strategies import PPO
from strategies.gae import GAE_LAMBDA
from parity import gpu
import optimizer
from value import BATCH, CLIP_NORM, SEED
from training.clipped import CLIP, REFERENCE_WEIGHT, STOP_KL, update

RATE = 3e-5
DEFAULT_EPOCHS = 1


def export(model, params, path):
    for i, layer in enumerate(model["layers"]):
        layer["weights"] = params[2 * i].T.ravel().tolist()
        layer["bias"] = params[2 * i + 1].tolist()
    model["context"]["weights"] = params[-1].T.ravel().tolist()
    path.write_text(json.dumps(model, separators=(",", ":"), allow_nan=False), encoding="utf-8")


def run(folder, critic, output, epochs, previous, learning_rate=None, gae_lambda=None, refit=False, *,
        memory=None, reference_weight=None):
    manifest = json.loads((folder / "schedule.json").read_bytes())
    if manifest.get("strategy", PPO) == PPO and gae_lambda is None:
        gae_lambda = GAE_LAMBDA
    if refit and (not critic or manifest.get("strategy")):
        raise ValueError("Refitting requires a legacy PPO collection and a critic")
    rate = learning_rate
    settings_before = json.loads((previous / optimizer.REPORT).read_bytes())["settings"] if previous else {}
    if rate is None:
        rate = settings_before["learningRate"] if previous and memory is not None else RATE
    if reference_weight is None:
        reference_weight = settings_before.get("referenceWeight", REFERENCE_WEIGHT)
    if not np.isfinite(reference_weight) or reference_weight < 0:
        raise ValueError("Expected a finite nonnegative reference weight")
    if not np.isfinite(rate) or rate <= 0:
        raise ValueError("Expected a finite positive learning rate")
    if epochs < 1:
        raise ValueError("Expected a positive epoch count")
    if manifest.get("generation", 1) > 1 and manifest.get("rotate") and previous is None:
        raise ValueError("Missing previous optimizer for rotating PPO run")
    if previous is not None and manifest.get("generation", 1) <= 1:
        raise ValueError("First generation must start with fresh optimizer state")
    output.mkdir()
    device, adapter = gpu.open_device() if memory is None else (memory.actor.device, memory.adapter)
    model, params, rows, advantage, evidence = collect(folder, critic, device, gae_lambda, memory=memory)
    transition = json.loads((critic / "report.json").read_bytes()) if refit else None
    adam = optimizer.resume(params, rate, previous, evidence, allow_rate_change=learning_rate is not None, refit=transition)
    if transition:
        evidence["previousCritic"] = transition["previousCritic"]
    start = adam.step
    result = update(params, rows, advantage, evidence["temperature"], device, adam, epochs, reference_weight)
    settings = dict(learningRate=adam.rate, seed=SEED, clip=CLIP, batch=BATCH, maxGradNorm=CLIP_NORM,
                    stopKL=STOP_KL, referenceWeight=reference_weight, gaeLambda=gae_lambda, gamma=1, epochs=epochs)
    path = output / "actor.json"
    export(model, params, path)
    state = dict(start=start, **optimizer.save(adam, output))
    report = dict(**evidence, adapter=adapter, settings=settings, **result, sha256=sha(path), optimizer=state)
    (output / optimizer.REPORT).write_text(json.dumps(report, indent=2, allow_nan=False), encoding="utf-8")
    print(len(result["steps"]), "updates", result["after"], "stable", result["stable"])
