"""Train a single turn-relative update from checked counterfactual continuations."""

import argparse
import json
from pathlib import Path

import numpy as np

from parity import FrozenPolicy, gpu, TOLERANCE
from actor_data import Decision
from optimizer import checksum, save, REPORT
from network import Adam
from strategies.turn_relative import Turn, relative_returns, turn_batch, POSITIONS_PER_BATCH
from training.clipped import train_batches, CLIP, STOP_KL, REFERENCE_WEIGHT
from training.trainer import export, RATE, DEFAULT_EPOCHS

STRATEGY = "turn-relative"


def verify(folder):
    plan = json.loads((folder / "schedule.json").read_bytes())
    audit = json.loads((folder / "audit.json").read_bytes())
    if (plan["policy"] != checksum(folder / "policy.json") or plan["roots"] != checksum(folder / "positions.json")
            or audit["schedule"] != checksum(folder / "schedule.json")
            or audit["turns"] != checksum(folder / "turns.jsonl")
            or audit["training"] != checksum(folder / "training.jsonl") or plan["positions"] != audit["positions"]):
        raise ValueError("Turn data changed after verification")

    return plan, audit


def encode(actor, position, plan):
    paths = position["paths"]
    if not 1 <= len(paths) <= plan["paths"] or position["owner"] not in (0, 1):
        raise ValueError("Invalid turn alternatives")
    lengths, winners, raw = [], [], []
    for path in paths:
        runs = path["runs"]
        if len(runs) != plan["worlds"] or any(r["winner"] not in (None, 0, 1) for r in runs):
            raise ValueError("Mismatched worlds")
        lengths.append([len(r["decisions"]) for r in runs])
        winners.append([r["winner"] for r in runs])
        for run in runs:
            if not run["decisions"] or run["decisions"][0]["selected"] != path["index"]:
                raise ValueError("Invalid branch root")
            raw.extend(run["decisions"])

    decisions = []
    worst = 0.
    for start in range(0, len(raw), gpu.MICRO_BATCH):
        records = raw[start:start+gpu.MICRO_BATCH]
        scores, _, _, x, offsets = (v.cpu().numpy() for v in actor.encode(records))
        for j, row in enumerate(records):
            n = len(row["scores"])
            if n < 2 or not 0 <= row["selected"] < n or n != len(row["entities"]["refs"]):
                raise ValueError("Invalid decision")
            logits = scores[j, :n].copy()
            error = float(np.max(np.abs(logits - row["scores"])))
            if not error < TOLERANCE:
                raise ValueError(f"Turn inference disagrees by {error}")
            worst = max(worst, error)
            scaled = logits.astype(np.float64) / plan["temperature"]
            logp = scaled[row["selected"]] - np.logaddexp.reduce(scaled)
            decisions.append(Decision(x[j, :n].copy(), offsets[j, :n].copy(), logits, logits, row["selected"], logp))

    return Turn(decisions, lengths, relative_returns(winners, position["owner"])), worst


def run(folder, epochs=DEFAULT_EPOCHS, rate=RATE, output=None):
    plan, audit = verify(folder)
    if not np.isfinite(rate) or rate <= 0 or epochs < 1 or not plan["temperature"] > 0:
        raise ValueError("Invalid training parameters")
    output = output or folder / "update"
    if output.exists():
        raise FileExistsError(output)
    device, adapter = gpu.open_device()
    model = json.loads((folder / "policy.json").read_bytes())
    actor = FrozenPolicy(model, device)
    turns, errors = [], []
    with (folder / "training.jsonl").open(encoding="utf-8") as stream:
        for index, line in enumerate(stream):
            position = json.loads(line)
            if position["id"] != index:
                raise ValueError("Unexpected position order")
            turn, error = encode(actor, position, plan)
            turns.append(turn)
            errors.append(error)
    signal = sum(bool(np.any(t.advantages)) for t in turns)
    if len(turns) != plan["positions"] or not signal:
        raise ValueError("Incomplete or uninformative turn collection")

    params = [p.cpu().numpy().copy() for p in actor.policy]
    adam = Adam(params, rate)

    def evaluate(ids, train):
        return turn_batch(params, turns, ids, plan["temperature"], device, train)

    result = train_batches(params, np.arange(len(turns)), evaluate, adam, epochs, POSITIONS_PER_BATCH)
    output.mkdir()
    path = output / "actor.json"
    export(model, params, path)
    settings = dict(epochs=epochs, learningRate=rate, temperature=plan["temperature"], clip=CLIP,
                    stopKL=STOP_KL, referenceWeight=REFERENCE_WEIGHT, batch=POSITIONS_PER_BATCH)
    report = dict(strategy=STRATEGY, actor=plan["policy"], adapter=adapter, positions=len(turns), active=signal,
                  decisions=sum(len(t.decisions) for t in turns), maxError=max(errors),
                  training=audit["training"], settings=settings, **result, sha256=checksum(path),
                  optimizer=save(adam, output))
    (output / REPORT).write_text(json.dumps(report, indent=2, allow_nan=False), encoding="utf-8")
    print(adapter, signal, "active positions,", len(result["steps"]), "updates", result["after"])
    if not result["stable"]:
        raise ValueError("Turn update failed stability checks")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("folder", type=Path)
    parser.add_argument("--epochs", type=int, default=DEFAULT_EPOCHS)
    parser.add_argument("--output", type=Path, help="New checkpoint directory for an independent run")
    parser.add_argument("--rate", type=float, default=RATE)
    run(**vars(parser.parse_args()))
