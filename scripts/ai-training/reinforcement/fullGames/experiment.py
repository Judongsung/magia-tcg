"""E33 uses the existing E32 control, objectives, constraints and export contract."""
import csv
import sys

import numpy as np

from turnDifference import experiment as pairs
from turnDifference.loss import TurnObjective
from .trainer import FullPass, prepare
from .evaluation import evaluate

REFERENCE = "e32-a-552b816"
AFTER_BACKWARD = {"gateGrad", "secondGrad", "heroGrad"} | {
    group + field for group in ("gate", "block", "new") for field in ("Rate", "Pre", "Adam")
}


def initialize(engine):
    data, initial = pairs.set_up(engine)
    rate = engine.read(engine.O / "control.json")["rate"]
    return TurnObjective(data, initial, engine.STEPS, rate)


def check(engine):
    aux = initialize(engine)
    original = engine.J.parent / REFERENCE / "results"
    if engine.digest(engine.O / "order.json") != engine.digest(original / "order.json"):
        raise ValueError("E32 data split or candidate order changed")
    with (original / "steps-B.csv").open(encoding="utf-8-sig") as f:
        expected = list(csv.DictReader(f))[:2]
    steps = engine.fit(pairs.CANDIDATE, auxiliary=aux, replay_e32=True)
    errors = {}
    for i, (ref, step) in enumerate(zip(expected, steps, strict=True)):
        for key, value in ref.items():
            if key == "model" or (i and key in AFTER_BACKWARD):
                continue
            errors[f"{i}/{key}"] = abs(float(step[key]) - float(value))
    if not errors or not all(np.isfinite(v) and v <= 1e-8 for v in errors.values()):
        raise ArithmeticError(f"E32 replay mismatch: {errors}")
    engine.save(engine.O / "e32-control.json", dict(maxError=max(errors.values()), errors=errors))
    print("E32 first update replay max error", max(errors.values()), flush=True)
    prepare(engine)


def fit(engine):
    if engine.read(engine.O / "e32-control.json")["maxError"] > 1e-8:
        raise ValueError("Incomplete E32 control")
    aux = initialize(engine)
    episodes = FullPass(engine, aux.model.epsilon)
    report = engine.fit(pairs.CANDIDATE, auxiliary=aux, episodes=episodes)
    episodes.finish()
    aux.save(engine.H / pairs.AUXILIARY)
    engine.save(engine.O / "aux-gradients.json", aux.diagnostics)
    engine.save(engine.O / "fit-B.json", report)
    ref = engine.read(engine.J.parent / REFERENCE / "results/trained.json")[pairs.CONTROL]
    if ref["sha"] != pairs.TEACHER or engine.digest(engine.H / "A.json") != pairs.TEACHER:
        raise ValueError("E31-A control changed")
    engine.save(engine.O / "trained.json", {pairs.CONTROL: ref, pairs.CANDIDATE: report})


if __name__ == "__main__":
    import train as trainer

    {"check": check, "fit": fit, "evaluate": evaluate}[sys.argv[1]](trainer)
