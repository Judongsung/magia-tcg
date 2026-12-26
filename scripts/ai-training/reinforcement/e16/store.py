"""Immutable E16 dataset views over reusable, checksummed pairs of games."""
import argparse
from contextlib import contextmanager
import fcntl
import hashlib
import json
from pathlib import Path
import re
import resource
import subprocess
import tempfile
import time
import uuid

import numpy as np

from cache import HERE, INDEX, encode_block
from model import BLOCKS, WIDTH, Encoder, digest

VERSION = "e16-pairs-v2"
ROOT = HERE.parents[3]
# v1 had no rule fingerprint. Accept only the measured archive and its original inputs.
PILOT_INDEX = "68c8600b289f25078a1589dd82eccaa6b4d81688cc5874f8cea3e0f3c753f2d4"
PILOT_RULES = "d87cff6b01ee1a720051cb867e7210bc9e213d0d673f32d331582340c012d6a1"
PILOT_SCHEDULES = "58d3961ec94d04165353cdb8c5765f80db31b7993b3d83f1475f795cde5ca1fb"
SPLITS = ("train", "validation", "test")
HEX = re.compile("[0-9a-f]{64}")


def canonical(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":"), allow_nan=False).encode()


def signature(value):
    return hashlib.sha256(canonical(value)).hexdigest()


def encoder_source(text):
    # Keep the original v2 fingerprint for the two head-only defaults above Encoder.
    prefix = text.split("class Residual(")[0]
    for key, default in (("BRANCH", 256), ("SEED", 62031)):
        prefix = re.sub(rf"^{key} = [0-9]+$", f"{key} = {default}", prefix, flags=re.MULTILINE)

    return prefix


def rules():
    """Fingerprint the feature path. The trainable head and optimizer are deliberately excluded."""
    training = HERE.parents[1]
    paths = [HERE / name for name in ("replay.ts", "stream.ts")]
    paths += [training / name for name in (
        "extract.ts", "model.ts", "directml_policy.py", "entity_encoder.py", "definition_encoder.py",
        "observation.py", "policy_attention.py", "zone_pooling.py", "reinforcement/parity.py")]
    for folder in ("src/game", "src/catalog", "src/constants", "src/storage/battle", "src/data",
                   "scripts/ai-simulation/matches", "scripts/ai-simulation/results", "scripts/ai-training/policy"):
        paths.extend(p for p in (ROOT / folder).rglob("*") if p.suffix in {".ts", ".json"})
    files = {str(p.relative_to(ROOT)): digest(p) for p in paths}
    files["encoder"] = encoder_source((HERE / "model.py").read_text())
    files["packing"] = (HERE / "cache.py").read_text().split("def convert(")[0]
    return signature(files)


def schedules(root):
    return signature([digest(root / folder / "schedule.json") for folder in
                      ("e8-f717c3c/recordings", "e10-df70141", "e12-diverse/recordings")])


def feature_key(contract, games):
    return signature([contract, [[g[k] for k in ("split", "seed", "starter", "hash", "identity")] for g in games]])


def validate(games):
    seen = set()
    hashes = set()
    for a, b in zip(games[::2], games[1::2], strict=True):
        seed = a["seed"]
        split = SPLITS[max(0, (seed or 0x6d2b79f5) % 10 - 7)]
        if (seed in seen or seed != b["seed"] or (a["starter"], b["starter"]) != (0, 1)
                or a["split"] != split or b["split"] != split):
            raise ValueError("Seed overlap, split leak or unpaired seats")
        seen.add(seed)
        for game in (a, b):
            if game["hash"] in hashes or not HEX.fullmatch(game["hash"]) or not HEX.fullmatch(game["identity"]):
                raise ValueError("Repeated or invalid game identity")
            hashes.add(game["hash"])
            labels = game["labels"]
            if not labels or game["decisions"] != len(labels):
                raise ValueError("Incomplete labels")
            steps = {}
            for step, n, target in labels:
                if step in steps or n < 2 or type(target) is not int or not 0 <= target < n:
                    raise ValueError("Invalid candidate label")
                steps[step] = n
            for step, mask in game["comparisons"].items():
                for indices in mask.values():
                    if not all(0 <= i < steps[int(step)] for i in indices):
                        raise ValueError("Invalid comparison")


@contextmanager
def source(root, base):
    cmd = ["node", HERE / "stream.ts", root, base]
    with subprocess.Popen(cmd, stdin=subprocess.PIPE, stdout=subprocess.PIPE) as child:
        try:
            header = json.loads(next(child.stdout))
            if header["policy"] != digest(base):
                raise ValueError("Policy changed during collection")
            contract = dict(version=VERSION, rules=rules(), policy=header["policy"], catalog=header["catalog"])
            games = [json.loads(next(child.stdout)) for _ in range(header["count"])]
            validate(games)
            yield contract, games, child
            child.stdin.close()
            if child.stdout.read(1) or child.wait():
                raise RuntimeError("Replay stream failed")
        except BaseException:
            child.kill()
            raise


def select(games, counts, seeds=None):
    if seeds is not None and len(set(seeds)) != len(seeds):
        raise ValueError("Repeated requested seed")
    pairs = {g["seed"]: i for i, g in enumerate(games) if g["starter"] == 0}
    indices = []
    for split, count in zip(SPLITS, counts, strict=True):
        available = [i for i in pairs.values() if games[i]["split"] == split]
        if split == "train" and seeds is not None:
            ids = [pairs[s] for s in seeds]
            if not set(ids).issubset(available):
                raise ValueError("Held-out seed requested for training")
        else:
            if count < 0 or count % 2 or count > len(available) * 2:
                raise ValueError("Expected an available even game count")
            ids = available[:count // 2]
        indices.extend(ids)
    return indices


def layout(games):
    n = sum(g["decisions"] for g in games)
    m = sum(label[1] for g in games for label in g["labels"])
    return np.dtype([("regions", "<f4", (n, sum(BLOCKS))), ("context", "<f4", (n, WIDTH)),
                     ("actions", "<f4", (m, WIDTH)), ("scores", "<f4", (m,)), ("orders", "S64", (n,))])


def labels(games):
    return np.array([[g["seed"], g["starter"], *row] for g in games for row in g["labels"]], dtype=np.int64)


def write_pair(root, key, games, arrays):
    if not np.array_equal(labels(games), arrays["labels"]):
        raise ValueError("Pair differs from source labels")
    data = np.empty(1, dtype=layout(games))
    for name in data.dtype.names:
        if arrays[name].shape != data[name][0].shape:
            raise ValueError("Bad feature shape")
        data[name][0] = arrays[name]
    with tempfile.NamedTemporaryFile(dir=root, delete=False) as tmp:
        data.tofile(tmp)
    path = Path(tmp.name)
    checksum = pair_digest(path, key)
    target = root / f"{key}.{checksum}.bin"
    try:
        target.hardlink_to(path)
    finally:
        path.unlink()
    return target


def pair_digest(path, key):
    return hashlib.sha256(key.encode() + path.read_bytes()).hexdigest()


def valid(path, games):
    return (not path.is_symlink() and path.is_file() and path.stat().st_size == layout(games).itemsize
            and pair_digest(path, path.name.split(".")[0]) == path.name.split(".")[1])


def legacy_pairs(folder, contract, root, games):
    if digest(folder / INDEX) != PILOT_INDEX or contract["rules"] != PILOT_RULES or schedules(root) != PILOT_SCHEDULES:
        raise ValueError("Unknown pilot provenance, rules or schedules")
    old = json.loads((folder / INDEX).read_bytes())
    if any(old["plan"][k] != contract[k] for k in ("policy", "catalog")):
        raise ValueError("Pilot policy or catalog differs")
    lookup = {g["hash"]: g for g in games}
    start = 0
    for block in old["blocks"]:
        original = old["plan"]["games"][start:start + block["games"]]
        start += block["games"]
        # PILOT_INDEX pins the exact original split, boundaries and per-block digests.
        path = folder / block["file"]
        if not path.is_file() or digest(path) != block["sha256"]:
            print("Skipping missing or corrupt pilot block", path)
            continue
        with np.load(path, allow_pickle=False) as archive:
            data = dict(archive)
        decision = candidate = 0
        for offset in range(0, len(original), 2):
            pair = original[offset:offset + 2]
            current = [lookup[g["hash"]] for g in pair]
            if any(any(g[k] != x[k] for k in g) for g, x in zip(pair, current, strict=True)):
                raise ValueError("Changed pilot source")
            end = decision + sum(g["decisions"] for g in current)
            limit = candidate + int(data["labels"][decision:end, 3].sum())
            values = {k: data[k][decision:end] for k in ("regions", "context", "orders", "labels")}
            values.update({k: data[k][candidate:limit] for k in ("actions", "scores")})
            yield feature_key(contract, current), current, values
            decision, candidate = end, limit


def read_view(path):
    record = json.loads(path.read_bytes())
    checksum = record.pop("checksum")
    contract = record["contract"]
    if checksum != signature(record) or contract["version"] != VERSION or contract["rules"] != rules():
        raise ValueError("Damaged or incompatible view")
    games = record["games"]
    validate(games)
    for name, i in zip(record["files"], range(0, len(games), 2), strict=True):
        pair = games[i:i + 2]
        key = feature_key(contract, pair)
        if not re.fullmatch(key + r"\.[0-9a-f]{64}\.bin", name) or not valid(path.parent / name, pair):
            raise ValueError(f"Invalid pair {key}")
    return record


def confirm(record, root, base):
    # A standalone archive proves integrity, not agreement with the current checkout and inputs.
    with source(root, base) as (contract, games, _):
        if contract != record["contract"]:
            raise ValueError("Stale encoder, policy or rules")
        current = {g["hash"]: g for g in games}
        for game in record["games"]:
            original = current.get(game["hash"])
            if not original or original["source"] != game["source"] or original["identity"] != game["identity"]:
                raise ValueError("Stale game or label metadata")


def build(args):
    started = time.perf_counter()
    view = args.view
    root = view.parent
    root.mkdir(parents=True, exist_ok=True)
    if view.suffix != ".json" or view.name == INDEX:
        raise ValueError("Use a separate named JSON view")
    with (root / ".lock").open("a") as lock, source(args.root, args.policy) as (contract, games, child):
        fcntl.flock(lock, fcntl.LOCK_EX)
        seeds = json.loads(args.seeds.read_bytes()) if args.seeds else None
        indices = select(games, (args.train, args.validation, args.test), seeds)
        chosen = [game for i in indices for game in games[i:i + 2]]
        if not chosen:
            raise ValueError("Empty selection")
        keys = [feature_key(contract, games[i:i + 2]) for i in indices]
        paths = {}
        damaged = []
        available = {}
        for path in root.glob("*.bin"):
            available.setdefault(path.name.partition(".")[0], []).append(path)
        for key, i in zip(keys, indices, strict=True):
            for path in available.get(key, []):
                if valid(path, games[i:i + 2]):
                    if key in paths:
                        raise ValueError("Ambiguous cached pair")
                    paths[key] = path
                else:
                    damaged.append(path)
        if args.plan:
            print(dict(games=len(chosen), reusable=2 * len(paths), missing=len(chosen)-2 * len(paths)))
            return
        # Relabel only after verifying the source. Targets are decision-local and never enter the encoder.
        targets = json.loads(args.targets.read_bytes()) if args.targets else {}
        selected = []
        for game in chosen:
            changes = targets.pop(game["hash"], {})
            rows = [[step, n, changes.pop(str(step), target)] for step, n, target in game["labels"]]
            if changes or (game["split"] != "train" and rows != game["labels"]):
                raise ValueError("Unknown step or held-out override")
            selected.append(dict(game, labels=rows))
        if targets:
            raise ValueError("Unknown game in label overrides")
        validate(selected)
        record = dict(contract=contract, games=selected)
        if view.exists():
            previous = json.loads(view.read_bytes())
            checksum = previous.pop("checksum")
            if checksum != signature(previous) or any(previous[k] != v for k, v in record.items()):
                raise ValueError("Use a new view for changed inputs, labels or selection")
        for path in damaged:
            print("Quarantined", path.name)
            path.rename(path.with_suffix(".bad-" + uuid.uuid4().hex))
        reused = len(paths)
        if args.legacy:
            needed = set(keys) - paths.keys()
            for key, pair, arrays in legacy_pairs(args.legacy, contract, args.root, games):
                if key in needed:
                    paths[key] = write_pair(root, key, pair, arrays)
        migrated = len(paths) - reused
        missing = [i for i, key in zip(indices, keys, strict=True) if key not in paths]
        encoder = Encoder(args.policy) if missing else None
        child.stdin.write(canonical([j for i in missing for j in (i, i + 1)]) + b"\n")
        child.stdin.flush()
        encoded = 0
        for i in missing:
            pair = games[i:i + 2]
            key = feature_key(contract, pair)
            arrays = encode_block(encoder, child.stdout, pair)
            paths[key] = write_pair(root, key, pair, arrays)
            encoded += len(arrays["labels"])
        record["files"] = [paths[key].name for key in keys]
        payload = canonical(dict(record, checksum=signature(record)))
        if view.exists():
            if payload != view.read_bytes():
                raise ValueError("Rebuilt pair differs from the original view")
        else:
            with tempfile.NamedTemporaryFile(dir=root, delete=False) as tmp:
                tmp.write(payload)
            view.hardlink_to(tmp.name)
            Path(tmp.name).unlink()
    print(dict(reused=2*reused, migrated=2*migrated, generated=2*len(missing), encoded=encoded,
               seconds=time.perf_counter()-started, pythonKiB=resource.getrusage(resource.RUSAGE_SELF).ru_maxrss,
               nodeKiB=resource.getrusage(resource.RUSAGE_CHILDREN).ru_maxrss))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("root", "policy", "view"):
        parser.add_argument(name, type=Path)
    group = parser.add_mutually_exclusive_group()
    group.add_argument("--train", type=int, default=256)
    group.add_argument("--seeds", type=Path)
    parser.add_argument("--validation", type=int, default=30)
    parser.add_argument("--test", type=int, default=0)
    parser.add_argument("--legacy", type=Path)
    parser.add_argument("--targets", type=Path)
    parser.add_argument("--plan", action="store_true")
    build(parser.parse_args())

