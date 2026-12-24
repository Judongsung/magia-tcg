"""Restore pre-action features for close, distinct-source alternatives."""
import json
from pathlib import Path
import subprocess

import numpy as np

from cached_value import COMPLETE, SCHEDULE, MATCHES, cached_games, read
from value_cache import FEATURES, LAYOUT
from optimizer import checksum
from parity import FrozenPolicy, TOLERANCE, gpu, output_errors
from value_data import SPLITS, VALUE_PHASE

MIN_SECOND = .20
MIN_MASS = .70
OTHER = -1
FORMAT = 1
REPLAY = Path(__file__).with_name("replay.ts")
KEYS = slice(0, 5)  # match, step, seat, first index, second index
PROBABILITIES = slice(5, 7)
CHOICE = 7
OUTCOME = 8


def check_plan(folder, plan):
    if (plan["phase"] != VALUE_PHASE or checksum(folder / "policy.json") != plan["policy"]
            or not 0 < plan["temperature"] < np.inf):
        raise ValueError("Expected the frozen self-play policy and positive temperature")
    compositions = {}
    seeds = set()
    sizes = {name: 0 for name in SPLITS}
    for game in plan["fixtures"]:
        split = game["split"]
        if game["seed"] in seeds:
            raise ValueError("Repeated fixture seed")
        seeds.add(game["seed"])
        sizes[split] += 2
        for slot in ("a", "b"):
            cards = plan["roster"][game[slot]]["cards"]
            key = tuple(sorted(c["cardId"] for c in cards for _ in range(c["count"])))
            if compositions.setdefault(key, split) != split:
                raise ValueError("Deck composition occurs in multiple splits")
    if not all(sizes.values()) or any(sizes[s] != sum(plan["counts"][s].values()) for s in SPLITS):
        raise ValueError("Unexpected or incomplete split sizes")

    return sizes


def encode(actor, records, temperature):
    samples = [item[0] for item in records]
    logits, context, zones, inputs, _, actions = actor.encode_actions(samples)
    scores = logits.cpu().numpy()
    errors = np.max(output_errors(samples, scores, temperature), axis=0)
    shared = np.column_stack((context.cpu().numpy(), zones.cpu().numpy()))
    cached = np.stack([item[1] for item in records])
    discrepancy = np.max(np.abs(shared - cached))
    if not np.all(errors < TOLERANCE) or not discrepancy < TOLERANCE:
        raise ValueError(f"Replay disagrees with frozen model: {errors}, {discrepancy}")
    ids = np.asarray([s["indices"] for s in samples])
    pair = np.arange(len(samples))[:, None], ids
    # Neither the chosen index nor the outcome enters either arm.
    features = np.concatenate((inputs.cpu().numpy()[pair], actions.cpu().numpy()[pair]), axis=2)
    if not np.isfinite(features).all():
        raise ValueError("Nonfinite action features")

    return features, np.array([*errors, discrepancy])


def extract_block(folder, plan, digest, offset, actor):
    args = ["node", str(REPLAY), str(folder), f"batch-{offset}", str(MIN_SECOND), str(MIN_MASS)]
    source = cached_games(folder, plan, digest, offset)
    examples, shared, batch, features = [], [], [], []
    errors = np.zeros(3)
    decisions = 0

    def flush():
        if not batch:
            return
        encoded, drift = encode(actor, batch, plan["temperature"])
        features.append(encoded)
        np.maximum(errors, drift, out=errors)
        batch.clear()

    with subprocess.Popen(args, stdout=subprocess.PIPE) as process:
        for (game, states, outcomes, _), line in zip(source, process.stdout, strict=True):
            record = json.loads(line)
            match = game["match"]
            if record["id"] != match["matchId"]:
                raise ValueError("Unexpected replay order")
            decisions += len(outcomes)
            for item in record["selected"]:
                i = item["i"]
                row = game["decisions"][i]
                a, b = item["indices"]
                p, q = item["probabilities"]
                selected = row["selected"]
                choice = 0 if selected == a else 1 if selected == b else OTHER
                if not (p >= q >= MIN_SECOND and p + q >= MIN_MASS and p + q <= 1 + 1e-10):
                    raise ValueError("Invalid pair probabilities")
                examples.append((match["matchId"], row["step"], row["owner"], a, b, p, q, choice, (outcomes[i]+1)/2))
                shared.append(states[i])
                batch.append((dict(item, scores=row["scores"], selected=selected,
                                   oldLogProbability=row["oldLogProbability"]), states[i]))
                if len(batch) == gpu.MICRO_BATCH:
                    flush()
        process.wait()
        if process.returncode:
            raise subprocess.CalledProcessError(process.returncode, args)
    flush()
    meta = np.asarray(examples, np.float64)
    return dict(meta=meta, states=np.stack(shared), arms=np.concatenate(features), errors=errors, decisions=decisions)


def dataset(folder, cache, device, adapter):
    plan = read(folder / SCHEDULE)
    sizes = check_plan(folder, plan)
    digest = checksum(folder / SCHEDULE)
    cache.mkdir(parents=True, exist_ok=True)
    # A completed snapshot can be consumed without re-running the extractor.
    # Never mix two producers when resuming an interrupted snapshot.
    first = cache / "pairs-0.json"
    producer = read(first)["key"]["replay"] if first.exists() else checksum(REPLAY)
    identity = dict(version=FORMAT, schedule=digest, policy=plan["policy"], minSecond=MIN_SECOND, minMass=MIN_MASS,
                    temperature=plan["temperature"], replay=producer)
    actor = None
    offset = 0
    parts = []
    blocks = {}
    while offset < sum(sizes.values()):
        marker = folder / f"batch-{offset}" / COMPLETE
        info = read(marker)
        count = info["count"]
        if not (info["plan"] == digest and info["offset"] == offset and count > 0 and count % 2 == 0):
            raise ValueError("Invalid source block")
        key = dict(identity, source=checksum(marker), offset=offset)
        path = cache / f"pairs-{offset}.npz"
        done = path.with_suffix(".json")
        if not done.exists():
            if checksum(REPLAY) != producer:
                raise ValueError("Replay code changed mid-extraction. Use a new cache directory.")
            if actor is None:
                actor = FrozenPolicy(read(folder / "policy.json"), device)
            print(f"Replaying {offset + 1}–{offset + count}", flush=True)
            arrays = extract_block(folder, plan, digest, offset, actor)
            np.savez(path, **arrays)
            done.write_text(json.dumps(dict(key=key, digest=checksum(path), adapter=adapter)), encoding="utf8")
        elif any(checksum(marker.parent / name) != info["files"][name] for name in (FEATURES, LAYOUT, MATCHES)):
            raise ValueError(f"Original source block changed: {offset}")
        saved = read(done)
        if saved["key"] != key or saved["digest"] != checksum(path):
            raise ValueError(f"Stale or corrupt pair cache: {path}")
        with np.load(path, allow_pickle=False) as data:
            parts.append(dict(data))
        blocks[str(offset)] = saved["digest"]
        offset += count
        print(f"Restored {offset}/{sum(sizes.values())} games, {len(parts[-1]['meta'])} eligible", flush=True)
    if offset != sum(sizes.values()):
        raise ValueError("Unexpected game count")
    meta, states, arms = (np.concatenate([p[key] for p in parts]) for key in ("meta", "states", "arms"))
    positions = (meta[:, 0].astype(int) - 1) // 2
    fixtures = plan["fixtures"]
    seeds = np.asarray([f["seed"] for f in fixtures])[positions]
    split = np.asarray([f["split"] for f in fixtures])[positions]
    evidence = dict(**identity, blocks=blocks, games=sizes, errors=np.max([p["errors"] for p in parts], axis=0).tolist(),
                    decisions=sum(int(p["decisions"]) for p in parts))

    return meta, states, arms, seeds, split, evidence
