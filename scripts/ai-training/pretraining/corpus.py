"""Verify normalized replay archives and repack them into small random-access blocks."""
from collections import Counter, defaultdict
from hashlib import sha256
import gzip
import json

from .storage import MIB, atomic, checked, claim, digest, encode, guard, read, save, sha

BEAM = "beam"
MIXED = "mixed"
LEGACY = ("e9", "e11")
GAMES = (BEAM, *LEGACY, "e12", "old", MIXED, "e34")
PAIRS = "pairs"
PILOT_GAMES = {source: 256 if source == BEAM else 128 for source in GAMES}
BLOCK = 16
FULL = "full"
PILOT = "pilot"
SMOKE = "smoke"


def reserve(seed):
    return sha(str(seed).encode("ascii"))


def eligible(seed):
    # Identical to sources(fixtures) in reinforcement/preference/selection.ts.
    def derive(a, b):
        return int.from_bytes(sha256(f"{a}/{b}".encode()).digest()[:4], "big")
    return derive(derive(62031, seed), 2) % 5 != 0


def entries(folder, spec):
    path = (folder / spec["path"]).resolve()
    if not path.is_relative_to(folder.resolve()):
        raise ValueError("Source path escapes the corpus")
    checked(path, spec["sha256"])
    count = 0
    with gzip.open(path) as f:
        for line in f:
            count += 1
            yield json.loads(line)
    if count != spec["count"]:
        raise ValueError(f"Row count mismatch: {path}")


def validate(game, source, pairs):
    payload = game["position" if pairs else "match"]
    decks = game["decks"]
    seed = payload["seed"]
    if (type(seed) is not int or not 0 <= seed < 2**32 or len(decks) != 2
            or payload["deckIds"] != [d["id"] for d in decks] or payload["startingPlayer"] not in (0, 1)
            or any(sum(x["count"] for x in d["cards"]) != 30 for d in decks)):
        raise ValueError(f"Bad fixture or nonstandard deck in {source}")
    if pairs:
        if (payload["split"] != "train" or game["direction"] not in (1, -1)
                or not 0 < game["weight"] <= 1 or payload["original"] == payload["alternative"]):
            raise ValueError("Invalid preference")
        return seed, payload["id"]
    teachers = game["teachers"]
    expected = [source == BEAM] * 2
    if source == MIXED:
        seats = payload["trial"]["variant"].split("/")
        if len(seats) != 2:
            raise ValueError("Missing mixed-policy seat labels")
        expected = [seat == BEAM for seat in seats]
    if (teachers != expected or not all(type(t) is bool for t in teachers)
            or payload.get("error") or not payload["result"] or not payload["stateHash"]
            or len(game["actions"]) != payload["actionCount"]):
        raise ValueError(f"Bad policy labels or incomplete match in {source}")
    steps = game.get("allowedSteps")
    if source in LEGACY:
        if (not steps or steps != sorted(set(steps)) or
                any(type(i) is not int or not 1 <= i <= len(game["actions"]) for i in steps)):
            raise ValueError("Invalid legacy step allow-list")
    elif steps is not None:
        raise ValueError("Unexpected step filter")
    return seed, payload["stateHash"]


def publish(root, key, rows):
    data = gzip.compress(encode(rows), compresslevel=1, mtime=0)
    path = root / (key + ".gz")
    checksum = sha(data)
    if not path.exists() or digest(path) != checksum:
        guard(root, len(data))
        with atomic(path) as f:
            f.write(data)
    return dict(key=key, count=len(rows), sha256=checksum)


def prepare(folder, root, player, schema, mode, identity, check_stop=lambda: None):
    source = read(folder / "manifest.json")
    if (source["version"] != 1 or source["catalog"] != schema["catalog"]
            or not isinstance(source["heldOutSeeds"], list)):
        raise ValueError("Corpus contract or card catalog mismatch")
    claim(root / "source.json", identity)
    receipt = root / "corpus.json"
    if receipt.exists():
        data = read(receipt)
        if data["signature"] != sha(encode(identity)):
            raise ValueError("Changed corpus identity")
        # A damaged raw cache is reconstructible without touching any checkpoint.
        if all((root / (b["key"] + ".gz")).is_file()
               and digest(root / (b["key"] + ".gz")) == b["sha256"] for b in data["blocks"]):
            return data
        print("Rebuilding damaged raw cache", flush=True)

    files = source["files"]
    if any(f["kind"] not in ("games", PAIRS) or f["source"] not in (*GAMES, "e13", "e16")
           or (f["kind"] == "games" and f["source"] not in GAMES) for f in files):
        raise ValueError("Unknown source")
    if len({f["path"] for f in files}) != len(files):
        raise ValueError("Repeated input file")
    if mode == FULL and not receipt.exists():
        compressed = sum((folder / f["path"]).stat().st_size for f in files)
        guard(root, 3 * compressed + 512 * MIB)
    holdout = set(source["heldOutSeeds"])
    if identity.get("evaluation"):
        evaluation = read(checked(root.parent/"evaluation.json", identity["evaluation"]))
        reserved = {case["seed"] for case in evaluation["fixtures"]}
    else:
        reserved = set()
    masked = set(player["reserved"]) if player else set()
    if mode != SMOKE and (not player or not holdout):
        raise ValueError("Player inputs and evaluation exclusions are required")
    seen, compared, marked = set(), set(), {}
    counts, dropped = Counter(), Counter()
    queues, blocks = defaultdict(list), []

    def flush(category):
        group = queues[category]
        if group:
            name, source_name = category
            ref = publish(root, f"{len(blocks):06d}", group)
            blocks.append(dict(ref, kind=name, source=source_name))
            group.clear()

    for spec in files:
        check_stop()
        family = spec["source"]
        pairs = spec["kind"] == PAIRS
        name = PAIRS if pairs else family
        limit = None if mode != PILOT else (128 if pairs else PILOT_GAMES[family])
        if limit and counts[name] >= limit:
            continue
        for game in entries(folder, spec):
            if limit and counts[name] >= limit:
                continue
            if pairs and (game["position"]["split"] != "train" or game["weight"] == 0):
                dropped["unlabelledOrHeldOutPair"] += 1
                continue
            seed, key = validate(game, family, pairs)
            if seed in reserved:
                raise ValueError(f"Evaluation seed in training archive: {seed}")
            if seed in holdout or reserve(seed) in masked or (family in ("old", MIXED) and not eligible(seed)):
                dropped["heldOut"] += 1
                continue
            if pairs:
                if key in compared:
                    dropped["duplicatePair"] += 1
                    continue
                compared.add(key)
            else:
                if key in seen:
                    dropped["duplicateMatch"] += 1
                    continue
                seen.add(key)
                if seed in marked and marked[seed] != family and not {marked[seed], family} <= set(LEGACY):
                    raise ValueError(f"Unexpected training seed overlap: {seed}")
                marked[seed] = family
            category = (spec["kind"], family)
            rows = queues[category]
            rows.append(game)
            counts[name] += 1
            if len(rows) == BLOCK:
                flush(category)
    for category in queues:
        flush(category)
    if mode == FULL and (any(not counts[s] for s in GAMES) or not counts[PAIRS]):
        raise ValueError(f"Missing full-data streams: {counts}")
    if mode == PILOT and any(counts[s] != n for s, n in PILOT_GAMES.items()):
        raise ValueError(f"Incomplete pilot: {counts}")
    if not counts[BEAM] or not any(counts[k] for k in GAMES[1:]):
        raise ValueError("Both beam and non-beam trajectories are required")
    result = dict(signature=sha(encode(identity)), blocks=blocks, counts=dict(counts),
                  dropped=dict(dropped), seeds=len(marked), pairs=len(compared))
    save(receipt, result)
    print("Verified corpus", counts, dropped, flush=True)
    return result
