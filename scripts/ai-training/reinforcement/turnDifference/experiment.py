"""E32 plugs into a verified copy of the E31 trainer. A = frozen E31-A, B = E32."""
import csv
import numpy as np
import torch

from . import probe
from .data import read_labels, summary, scaling, signed_log, TRAIN, VALIDATION
from .loss import damping, TurnObjective, restore, calibrate
from .research import CONTROL, CANDIDATE, compare

REFERENCE = "e31-a-552b816"
TEACHER = "5aff1b35113279fb37193e6496bf38611b833aa87f32b42ac5f0a3ccccac96c9"
AUXILIARY = "forecast.npz"
DECISION_COUNT = {TRAIN: 3840, VALIDATION: 1027}


def inputs(engine, part, info, offsets):
    data = read_labels(engine.O, part, info, offsets, teacher=TEACHER)
    if len(data.rows) + sum(data.skipped.values()) != DECISION_COUNT[part]:
        raise ValueError("Incomplete split")
    if part != TRAIN:
        return data
    lookup = {r["id"]: r for r in engine.records[:engine.N]}
    for row in data.rows:
        item = lookup[row["id"]]
        if [item["original"], item["alternative"]] != row["pair"]:
            raise ValueError("Training pair order mismatch")

    return data


@torch.no_grad()
def representations(trainer, parameters, batches, seq):
    values = []
    trainer.features(batches, parameters, seq, representations=values)

    return values[0]


def set_up(trainer):
    if trainer.prior_setup() != trainer.read(trainer.O / "design.json")["HD"]:
        raise ValueError("Changed E31 design")
    data = inputs(trainer, TRAIN, trainer.info, trainer.seq[2])
    initial = representations(trainer, trainer.parameters(CONTROL), trainer.batches, trainer.seq)
    hidden = initial[:trainer.seq[2][trainer.N]].numpy()
    if hidden.shape != (45116, 32):
        raise ValueError("Recheck E31 public feature packing")

    return data, hidden


def preflight(trainer):
    data, hidden = set_up(trainer)
    if trainer.digest(trainer.O / "order.json") != trainer.digest(
            trainer.J.parent / REFERENCE / "results/order.json"):
        raise ValueError("E31 training order changed")
    diagnostic = probe.cross_validate(data, hidden)
    calibration = calibrate(data, hidden, trainer.STEPS)
    trainer.save(trainer.O / "probe.json", dict(data=summary(data), metrics=diagnostic, calibration=calibration))
    print("training-only forecast calibration", calibration, flush=True)
    aux = TurnObjective(data, hidden, trainer.STEPS, calibration["rate"])
    steps = trainer.fit(CONTROL, auxiliary=aux, check_only=True)
    with (trainer.J.parent / REFERENCE / "results/steps-A.csv").open(encoding="utf-8-sig") as f:
        reference = list(csv.DictReader(f))[:2]
    differences = {}
    # Step 1 observes the result of the first update, before a second backward pass.
    update_only = {"gateGrad", "secondGrad", "heroGrad"} | {
        group + key for group in ("gate", "block", "new") for key in ("Rate", "Pre", "Adam")
    }
    for i, step in enumerate(steps):
        for k, v in reference[i].items():
            if i == 1 and k in update_only:
                continue
            if k != "model" and v != "":
                differences[f"{i}/{k}"] = abs(float(v) - float(step[k]))
    if len(steps) != 2 or not all(np.isfinite(x) for x in differences.values()) or max(differences.values()) > 1e-8:
        raise ArithmeticError(f"Zero-weight control mismatch: {differences}")
    trainer.save(trainer.O / "control.json", dict(maxError=max(differences.values()), errors=differences,
                                                 rate=calibration["rate"]))
    print("probe and E31-A zero-weight control passed", flush=True)


def train(trainer):
    rate = trainer.read(trainer.O / "control.json")["rate"]
    data, hidden = set_up(trainer)
    aux = TurnObjective(data, hidden, trainer.STEPS, rate)
    report = trainer.fit(CANDIDATE, auxiliary=aux)
    aux.save(trainer.H / AUXILIARY)
    trainer.save(trainer.O / "aux-gradients.json", aux.diagnostics)
    trainer.save(trainer.O / "fit-B.json", report)
    ref = trainer.read(trainer.J.parent / REFERENCE / "results/fit-A.json")
    if ref["sha"] != TEACHER or trainer.digest(trainer.H / "A.json") != TEACHER:
        raise ValueError("Teacher changed")
    trainer.save(trainer.O / "trained.json", {CONTROL: ref, CANDIDATE: report})


@torch.no_grad()
def evaluate(trainer):
    data, hidden = set_up(trainer)
    scale, active = scaling(data.delta, data.mask)
    model, saved_scale, saved_active = restore(trainer.H / AUXILIARY, data)
    eps = damping(hidden)
    np.testing.assert_array_equal(saved_scale, scale)
    np.testing.assert_array_equal(saved_active, active)
    if model.epsilon != eps:
        raise ValueError("Forecast normalization changed")
    # No head argument means the common E23 + P initialization. Use saved policies
    # for both sides of the representation comparison and the same ridge estimator.
    heads = {k: trainer.parameters(k, trainer.read(trainer.H / (k + ".json"))) for k in (CONTROL, CANDIDATE)}
    def training_features(p):
        return representations(trainer, p, trainer.batches, trainer.seq).numpy()

    x = {k: probe.design(data, training_features(p), eps) for k, p in heads.items()}
    target = signed_log(data.delta) / scale
    del hidden
    trainer.batches.clear()
    batches, _, info = trainer.dataset(VALIDATION)
    seq = trainer.sequence(batches)
    check = inputs(trainer, VALIDATION, info, seq[2])
    if check.fields != data.fields or check.classes != data.classes:
        raise ValueError("Different validation target schema")
    if {r["seed"] for r in info} & {r["seed"] for r in trainer.info}:
        raise ValueError("Validation seed in training")
    vectors = {k: representations(trainer, p, batches, seq) for k, p in heads.items()}
    references = {}
    for k, metric in ((CONTROL, "e31Ridge"), (CANDIDATE, "e32Ridge")):
        test = probe.design(check, vectors[k].numpy(), eps)
        references[metric] = probe.regress(x[k], target, data.mask & active, test)
    metrics = probe.evaluate(check, vectors[CANDIDATE], model, scale, active, references, data)
    trainer.save(trainer.O / "validation-forecast.json", dict(data=summary(check), metrics=metrics))
    comparison = compare(trainer.rows(trainer.O / "turns.jsonl"), trainer.read(trainer.O / "decision.json"),
                         trainer.read(trainer.O / "tactics.json")["cases"])
    trainer.save(trainer.O / "research.json", comparison)


if __name__ == "__main__":
    import sys
    import train as trainer

    {"check": preflight, "fit": train, "evaluate": evaluate}[sys.argv[1]](trainer)
