"""Recover frozen E12-C inputs for complete games, in resumable paired blocks."""
from concurrent.futures import ThreadPoolExecutor
import json
from pathlib import Path
import subprocess
from time import monotonic

import numpy as np

from parity import FrozenPolicy, TOLERANCE, gpu, output_errors
from optimizer import checksum
from value_data import TRAIN, VALIDATION, targets

BLOCK = 64
ENCODER_BATCH = 64
ACTION_BUCKET = 12
CHECK_EVERY = 100
SOURCE = "source.json"
COMPLETE = "complete.json"
REPLAYER = Path(__file__).with_name("replay.ts")
VERSION = 1


def checked(data):
    raw = json.dumps(data, allow_nan=False, sort_keys=True)
    return raw.encode("utf8")


def validate_games(games, used):
    if len(games) % 2:
        raise ValueError("Expected both starts for every fixture")
    for first, second in zip(games[::2], games[1::2], strict=True):
        left, right = first["match"], second["match"]
        seed = left["seed"]
        if (seed in used or seed != right["seed"] or left["deckIds"] != right["deckIds"]
                or left["startingPlayer"] != 0 or right["startingPlayer"] != 1
                or first["split"] not in (TRAIN, VALIDATION) or first["split"] != second["split"]):
            raise ValueError(f"Invalid paired assignment for seed {seed}")
        used.add(seed)
    for game in games:
        rows = game["decisions"]
        if not rows or any(len(row["scores"]) < 2 or not 0 <= row["selected"] < len(row["scores"]) for row in rows):
            raise ValueError("Invalid action set or empty game")
        targets(rows, game["match"]["result"]["winner"])


def embeddings(model, batch, raw):
    scores, context, zones, actions, _, hidden = model.encode_actions(batch)
    parts = [t.cpu().numpy() for t in (scores, context, zones, actions, hidden)]
    mask = np.arange(parts[0].shape[1]) < np.array([len(row["scores"]) for row in batch])[:, None]
    arms = np.concatenate((parts[3][:, :, -raw:][mask], parts[4][mask]), axis=1)

    return parts[0], arms, np.concatenate(parts[1:3], axis=1)


def encode(games, source, model, cpu, audit):
    rows = [row for game in games for row in game["decisions"]]
    raw = source["rawWidth"]
    # Limit padding on the GPU. Put both decisions and their ragged candidate lists back in log order.
    order = sorted(range(len(rows)), key=lambda i: (len(rows[i]["scores"]) // ACTION_BUCKET, len(rows[i]["entities"]["tokens"])))
    lengths = np.array([len(r["scores"]) for r in rows])
    starts = lengths.cumsum() - lengths
    arms, shared = [], []
    maximum = 0.
    checks = 0
    for start in range(0, len(rows), ENCODER_BATCH):
        batch = [rows[i] for i in order[start:start+ENCODER_BATCH]]
        current = embeddings(model, batch, raw)
        error = np.max(output_errors(batch, current[0], source["temperature"]))
        if audit or (start // ENCODER_BATCH) % CHECK_EVERY == 0:
            reference = embeddings(cpu, batch, raw)
            error = np.max([error, *(np.abs(x - y).max() for x, y in zip(current, reference, strict=True))])
            checks += len(batch)
        if not error < TOLERANCE:
            raise ValueError(f"DAE replay differs from stored scores or CPU at {start}: {error}")
        maximum = max(maximum, float(error))
        arms.append(current[1])
        shared.append(current[2])
    matches = [g["match"] for g in games]
    kinds, codes = np.unique([kind for row in rows for kind in row["types"]], return_inverse=True)
    indices = np.concatenate([np.arange(starts[i], starts[i] + lengths[i]) for i in order])
    data = dict(arms=np.concatenate(arms)[np.argsort(indices)], shared=np.concatenate(shared)[np.argsort(order)],
                sizes=np.array([len(g["decisions"]) for g in games]),
                seeds=np.array([m["seed"] for m in matches], np.int64),
                train=np.array([g["split"] == TRAIN for g in games]),
                winners=np.array([-1 if m["result"]["winner"] is None else m["result"]["winner"] for m in matches]),
                first=np.array([m["startingPlayer"] for m in matches]),
                lengths=lengths,
                scores=np.concatenate([r["scores"] for r in rows]), kinds=kinds, codes=codes.astype(np.int32))
    for key in ("turn", "owner", "selected", "sampled", "outOfTurn"):
        data[key] = np.array([r[key] for r in rows])
    if not all(np.isfinite(data[k]).all() for k in ("arms", "shared", "scores")):
        raise ValueError("Nonfinite DAE input")
    stats = dict(decisions=len(rows), candidates=len(data["arms"]), checks=checks, maxError=maximum,
                 unknown=sorted({key for g in games for key in g["unknown"]}))

    return data, stats


def save_json(path, data):
    tmp = path.with_suffix(".part")
    tmp.write_bytes(checked(data))
    tmp.replace(path)


def load_block(stream, size):
    games = []
    for _ in range(size):
        line = stream.readline()
        if not line:
            raise ValueError("Replay ended before the expected game count")
        games.append(json.loads(line))

    return games


def restore(output, folders, pilot):
    output.mkdir(parents=True, exist_ok=True)
    markers, used = [], set()
    offset = 0
    while (not pilot or offset < BLOCK) and (output / f"block-{offset}.json").exists():
        marker = json.loads((output / f"block-{offset}.json").read_bytes())
        if (marker["source"] != checksum(output / SOURCE) or marker["offset"] != offset
                or marker["count"] <= 0 or marker["digest"] != checksum(output / f"block-{offset}.npz")):
            raise ValueError(f"DAE resume mismatch at {offset}")
        markers.append(marker)
        used.update(marker["seeds"])
        offset += marker["count"]
    cmd = ["node", str(REPLAYER), str(offset), str(BLOCK if pilot else 0), *map(str, folders)]
    with ThreadPoolExecutor(max_workers=1) as reader, subprocess.Popen(
            cmd, stdout=subprocess.PIPE, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0)) as child:
        try:
            header = child.stdout.readline()
            if not header:
                raise ValueError("Missing self-play replay header")
            source = dict(json.loads(header), version=VERSION, encoder=checksum(Path(__file__)),
                          replay=checksum(REPLAYER))
            identity = output / SOURCE
            if not identity.exists():
                save_json(identity, source)
            if checked(source) != identity.read_bytes():
                raise ValueError("Changed DAE data source or encoder. Use a new directory.")
            device, adapter = gpu.open_device()
            print(adapter, "games", source["count"], "resume", offset, flush=True)
            policy = json.loads((folders[0] / "policy.json").read_bytes())
            model, cpu = FrozenPolicy(policy, device), FrozenPolicy(policy, "cpu")
            limit = min(BLOCK, source["count"]) if pilot else source["count"]
            if offset < limit:
                pending = reader.submit(load_block, child.stdout, min(BLOCK, limit-offset))
            while offset < limit:
                begin = monotonic()
                n = min(BLOCK, limit-offset)
                games = pending.result()
                if offset + n < limit:
                    pending = reader.submit(load_block, child.stdout, min(BLOCK, limit-offset-n))
                validate_games(games, used)
                data, stats = encode(games, source, model, cpu, offset == 0)
                file = output / f"block-{offset}.npz"
                with file.open("wb") as stream:
                    np.savez(stream, **data)
                marker = dict(offset=offset, count=n, seeds=data["seeds"][::2].tolist(), digest=checksum(file),
                              source=checksum(identity), elapsed=monotonic()-begin, adapter=adapter, **stats)
                save_json(file.with_suffix(".json"), marker)
                markers.append(marker)
                offset += n
                print(offset, "/", limit, "rows", stats["decisions"], "error", stats["maxError"],
                      "seconds", round(marker["elapsed"], 2), flush=True)
                del games, data
            if child.stdout.read(1) or child.wait():
                raise ValueError("Replay did not finish at the expected boundary")
        except BaseException:
            child.kill()
            raise
    if len(used) * 2 != offset:
        raise ValueError("Duplicate seeds across restored blocks")
    report = dict(source=checksum(identity), count=offset, markers=markers)
    save_json(output / ("pilot.json" if pilot else COMPLETE), report)

    return report
