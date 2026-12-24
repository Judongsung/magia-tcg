"""One local DirectML process for a complete generation. Only framed replies go to stdout."""

import argparse
from contextlib import redirect_stdout
import json
import sys
from pathlib import Path

from parity import FrozenPolicy, gpu
from optimizer import checksum
from rollout_memory import RolloutMemory

CURRENT = "policy"
REFERENCE = "reference"
FILES = {CURRENT: "policy.json", "prior": "prior.json", REFERENCE: "reference.json"}


def serve(folder, train, previous, value_cache=None, verify_features=False, preference=None,
          compare_preference=None, **options):
    plan = json.loads((folder / "schedule.json").read_bytes())
    device, adapter = gpu.open_device()
    models = {}
    memory = None
    training = bool(plan.get("compact"))
    cache = None
    if not training and (train or previous or options.get("refit")):
        raise ValueError("Inconsistent training mode")
    for name, filename in FILES.items():
        if not training and name != CURRENT and name not in plan:
            continue
        path = folder / filename
        if checksum(path) != plan[name]:
            raise ValueError(f"Checkpoint mismatch for {name}")
        policy = json.loads(path.read_bytes())
        models[name] = FrozenPolicy(policy, device)
        if value_cache is not None:
            from value_cache import ValueCache
            from value_data import VALUE_PHASE
            if training or name != CURRENT or plan["phase"] != VALUE_PHASE:
                raise ValueError("Expected frozen value collection")
            cache = ValueCache(value_cache, policy, verify_features)
        if training and name == CURRENT:
            memory = RolloutMemory(models[name], adapter, plan, policy)
    correct = compare = None
    if compare_preference and not preference:
        raise ValueError("Comparison requires two preference heads")
    if preference is not None:
        from preference.head import predictor
        if training or cache is not None or set(models) != {CURRENT}:
            raise ValueError("Preference evaluation requires one frozen policy")
        _, correct = predictor(preference, plan[CURRENT])
        if compare_preference:
            _, compare = predictor(compare_preference, plan[CURRENT])
        models[REFERENCE] = models[CURRENT]
    print(json.dumps(dict(adapter=adapter)), flush=True)
    for line in sys.stdin.buffer:
        request = json.loads(line)
        if memory is not None and "match" in request:
            memory.finish_match(line, request)
            continue
        batch = request["batch"]
        if not 0 < len(batch) <= plan["directmlBatch"]:
            raise ValueError("Invalid inference batch size")
        model = models[request["model"]]
        apply_correction = correct is not None and request["model"] == CURRENT
        encoded = model.encode_actions(batch) if apply_correction else model.encode(batch)
        if memory is not None and request["model"] == CURRENT:
            memory.remember(batch, encoded)
        if cache is not None:
            if request["model"] != CURRENT:
                raise ValueError("Expected self-play")
            cache.remember(batch, encoded)
        if compare is not None:
            if not apply_correction:
                raise ValueError("Expected current policy for comparison")
            # Both heads see the same frozen embeddings. Trim each padded row before packing.
            shared = tuple(t.cpu() if t is not None else None for t in encoded)
            views = (shared[0].numpy(), correct(shared), compare(shared))
            scores = []
            for i, item in enumerate(batch):
                n = len(item["entities"]["refs"])
                scores.append([v for view in views for v in view[i, :n].tolist()])
        else:
            logits = correct(encoded) if apply_correction else encoded[0].cpu().numpy()
            scores = [row[:len(item["entities"]["refs"])].tolist() for item, row in zip(batch, logits, strict=True)]
        print(json.dumps(dict(id=request["id"], scores=scores), allow_nan=False), flush=True)

    if cache is not None:
        cache.finish()
    if memory is not None:
        from training.trainer import run, DEFAULT_EPOCHS
        from optimizer import REPORT
        if previous:
            settings = json.loads((previous / REPORT).read_bytes())["settings"]
            options.setdefault("epochs", settings["epochs"])
            options.setdefault("gae_lambda", settings.get("gaeLambda"))
        else:
            options.setdefault("epochs", DEFAULT_EPOCHS)
        with redirect_stdout(sys.stderr):
            run(folder, train, folder / "update", previous=previous, memory=memory, **options)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("folder", type=Path)
    parser.add_argument("--train", type=Path)
    parser.add_argument("--previous", type=Path)
    parser.add_argument("--epochs", type=int, default=argparse.SUPPRESS)
    parser.add_argument("--learning-rate", type=float, default=argparse.SUPPRESS)
    parser.add_argument("--reference-weight", type=float, default=argparse.SUPPRESS)
    parser.add_argument("--gae-lambda", type=float, default=argparse.SUPPRESS)
    parser.add_argument("--refit", action="store_true")
    parser.add_argument("--value-cache", type=Path)
    parser.add_argument("--verify-features", action="store_true")
    parser.add_argument("--preference", type=Path)
    parser.add_argument("--compare-preference", type=Path)
    serve(**vars(parser.parse_args()))
