"""Stream verified replays into independent FP32 blocks. A manifest commit follows each block."""
import argparse
import json
from pathlib import Path
import resource
import subprocess
import time

import numpy as np
import torch

from model import Encoder, FORMAT, SEED, digest

HERE = Path(__file__).resolve().parent
BLOCK = 8
MICRO = 32
TRAIN = 256
TOTAL = TRAIN + 30
INDEX = "cache.json"


def save(path, data):
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(data, separators=(",", ":"), allow_nan=False))
    tmp.replace(path)


def verify(root, manifest, complete=True):
    offset = 0
    plan = manifest["plan"]
    if (manifest["format"] != FORMAT or plan["seed"] != SEED or len(plan["games"]) != TOTAL
            or [g["split"] for g in plan["games"]] != ["train"] * TRAIN + ["validation"] * (TOTAL - TRAIN)):
        raise ValueError("Unexpected pilot split or cache format")
    pairs = list(zip(plan["games"][::2], plan["games"][1::2], strict=True))
    if (len({a["seed"] for a, _ in pairs}) != len(pairs)
            or any(a["seed"] != b["seed"] or (a["starter"], b["starter"]) != (0, 1) for a, b in pairs)):
        raise ValueError("Duplicate seed or unpaired starting seats")
    for block in manifest["blocks"]:
        path = root / f"block-{offset}.npz"
        if (offset >= TOTAL or block["split"] != plan["games"][offset]["split"]
                or path.name != block["file"] or digest(path) != block["sha256"]
                or block["games"] != min(BLOCK, TOTAL - offset)):
            raise ValueError(f"Invalid cache block {offset}")
        offset += block["games"]
    if complete and offset != TOTAL:
        raise ValueError("Incomplete E16 cache")
    return offset


def encode_block(encoder, stream, games):
    states, actions, contexts, scores, labels, orders, comparisons = [], [], [], [], [], [], []
    for game in games:
        record = json.loads(next(stream))
        rows = record["rows"]
        if record["hash"] != game["hash"] or len(rows) != game["decisions"]:
            raise ValueError("Mismatched game")
        for start in range(0, len(rows), MICRO):
            batch = rows[start:start + MICRO]
            for row, values in zip(batch, encoder.encode(batch), strict=True):
                state, moves, context, logits = values
                states.append(state)
                actions.append(moves.clone())
                contexts.append(context.clone())
                scores.append(logits.clone())
                orders.append(row["order"])
                labels.append((game["seed"], game["starter"], row["step"], len(moves), row["selected"]))
                if row.get("comparisons"):
                    for key, indices in row["comparisons"].items():
                        if key not in ("defeated", "alternatives") or not all(0 <= i < len(moves) for i in indices):
                            raise ValueError("Bad comparison index")
                        comparisons.extend((len(labels) - 1, key == "defeated", i) for i in indices)
    arrays = dict(regions=torch.stack(states).numpy(), actions=torch.cat(actions).numpy(),
                  context=torch.stack(contexts).numpy(), scores=torch.cat(scores).numpy())
    if any(not np.isfinite(x).all() for x in arrays.values()):
        raise ValueError("Non-finite frozen features")
    return dict(**arrays, labels=np.asarray(labels, np.int64), orders=np.asarray(orders, "S64"),
                comparisons=np.asarray(comparisons, np.int32).reshape(-1, 3))


def convert(root, base, output, limit):
    started = time.perf_counter()
    output.mkdir(parents=True, exist_ok=True)
    index = output / INDEX
    previous = json.loads(index.read_bytes()) if index.exists() else None
    offset = verify(output, previous, False) if previous else 0
    end = TOTAL if limit is None else min(TOTAL, offset + limit * BLOCK)
    encoder = Encoder(base)
    cmd = ["node", HERE / "replay.ts", root, base, str(offset), str(end)]
    with subprocess.Popen(cmd, stdout=subprocess.PIPE) as child:
        try:
            plan = json.loads(next(child.stdout))
            manifest = previous or dict(format=FORMAT, plan=plan, blocks=[], runs=[])
            if manifest["plan"] != plan or plan["policy"] != digest(base):
                raise ValueError("Changed replay plan or policy")
            verify(output, manifest, False)
            ready = time.perf_counter()
            print(f"Verified {offset} cached games. Converting through {end}", flush=True)
            for start in range(offset, end, BLOCK):
                before = time.perf_counter()
                games = plan["games"][start:start + BLOCK]
                arrays = encode_block(encoder, child.stdout, games)
                path = output / f"block-{start}.npz"
                tmp = path.with_suffix(".tmp")
                with tmp.open("wb") as file:
                    np.savez(file, **arrays)
                tmp.replace(path)
                entry = dict(file=path.name, sha256=digest(path), games=len(games), split=games[0]["split"],
                             decisions=len(arrays["labels"]), candidates=len(arrays["scores"]),
                             bytes=path.stat().st_size, seconds=time.perf_counter()-before)
                manifest["blocks"].append(entry)
                save(index, manifest)
                print(start, entry["decisions"], entry["candidates"], round(entry["seconds"], 3), flush=True)
            if child.stdout.read() or child.wait():
                raise RuntimeError("Replay process failed")
        except BaseException:
            child.kill()
            raise
    run = dict(start=offset, end=end, setup=ready-started, seconds=time.perf_counter()-started,
               pythonKiB=resource.getrusage(resource.RUSAGE_SELF).ru_maxrss,
               nodeKiB=resource.getrusage(resource.RUSAGE_CHILDREN).ru_maxrss)
    manifest["runs"].append(run)
    verify(output, manifest, end == TOTAL)
    save(index, manifest)
    print(run)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    parser.add_argument("policy", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--blocks", type=int)
    args = parser.parse_args()
    if args.blocks is not None and args.blocks < 1:
        parser.error("Expected a positive block count")
    convert(args.root, args.policy, args.output, args.blocks)
