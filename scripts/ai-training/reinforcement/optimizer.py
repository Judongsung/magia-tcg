"""Carry Adam moments across on-policy batches, bound to the exact exported actor."""

import hashlib
import json

import numpy as np

from network import Adam

STATE = "adam.npz"
REPORT = "actor-report.json"


def checksum(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def moments(optimizer):
    for name in ("first", "second"):
        for i, value in enumerate(getattr(optimizer, name)):
            yield f"{name}_{i}", value


def save(optimizer, directory):
    path = directory / STATE
    np.savez(path, step=optimizer.step, **dict(moments(optimizer)))

    return dict(step=optimizer.step, sha256=checksum(path))


def resume(params, rate, previous, evidence, *, allow_rate_change=False, refit=None):
    optimizer = Adam(params, rate)
    expected_critic = evidence.get("critic")
    if refit is not None:
        if (previous is None or not refit["passed"] or refit["checkpoint"] != evidence["actor"] or
                refit["actor"] != evidence["reference"] or refit["critic"] != expected_critic):
            raise ValueError("Critic refit must belong to this actor checkpoint")
        expected_critic = refit["previousCritic"]
    if previous is None:
        return optimizer
    report = json.loads((previous / REPORT).read_bytes())
    path = previous / STATE
    state = report["optimizer"]
    if report.get("strategy") != evidence.get("strategy"):
        raise ValueError("Cannot switch strategy while resuming Adam")
    if (not report["stable"] or report["sha256"] != evidence["actor"] or
            report["generation"] + 1 != evidence["generation"] or
            (report["settings"]["learningRate"] != rate and not allow_rate_change) or
            report["reference"] != evidence["reference"] or report["critic"] != expected_critic or
            state["sha256"] != checksum(path)):
        raise ValueError("Adam checkpoint does not match this PPO generation")
    with np.load(path, allow_pickle=False) as archive:
        optimizer.step = int(archive["step"])
        if optimizer.step <= 0 or optimizer.step != state["step"]:
            raise ValueError("Invalid Adam step")
        for name, target in moments(optimizer):
            source = archive[name]
            if source.shape != target.shape or source.dtype != target.dtype or not np.isfinite(source).all():
                raise ValueError(f"Invalid Adam moment {name}")
            target[:] = source

    return optimizer
