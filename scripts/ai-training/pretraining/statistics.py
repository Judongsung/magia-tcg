"""One verified replay pass for train-only vocabulary, scales and seat frequencies."""
from collections import Counter, defaultdict
from math import sqrt
import gzip
import json
import time
import zlib

import numpy as np

from fullGames.dataset import CLASSES, STRATA, decode
from turnDifference.data import FEATURE_FLOOR, signed_log
from samples import MIN_STD
from .corpus import BEAM, FULL, LEGACY, PAIRS
from .storage import atomic, encode, guard, read, save, sha

ANCHOR = "beam"
BULK = "bulk"
IMITATE = "teachers"
RANK = "rank"


def groups(records, spec):
    # Rows of one seat/phase/game stay together in a block. Shared legacy
    # prefixes were already assigned a single copy by the allowedSteps index.
    if spec["kind"] == PAIRS:
        yield RANK, records
    elif spec["source"] == BEAM:
        yield ANCHOR, records
        yield IMITATE, records
    else:
        yield BULK, records
        yield IMITATE, [r for r in records if r["teacher"]]


def family(spec):
    return "legacy" if spec["source"] in LEGACY else spec["source"]


def distribute(rows):
    counts = Counter((r["index"], r["owner"], r["cell"]) for r in rows)
    for r in rows:
        size = counts[r["index"], r["owner"], r["cell"]]
        yield r, 1. / size


def weights(batch, spec, plan):
    source = family(spec)
    if spec["kind"] == PAIRS:
        for row in batch["records"]:
            unit = plan["weights"][RANK][row["cell"]][source]
            row[RANK] = unit * row["confidence"] / max(1., plan["rankTotals"][row["rankGroup"]])
        return
    for stream, rows in groups(batch["records"], spec):
        for row, mass in distribute(rows):
            factor = plan["weights"][stream][row["cell"]][source]
            row[stream] = mass * factor


def summarize(batch, spec):
    counts = {}
    freq = {}
    rows = batch["records"]
    for stream, subset in groups(rows, spec):
        if stream == RANK:
            counts[RANK] = len(subset)
            continue
        amounts = Counter()
        for row, w in distribute(subset):
            amounts[row["cell"]] += w
        freq[stream] = dict(amounts)
        counts[stream] = len(subset)
    data = dict(columns=batch["columns"], decisions=batch["decisions"], candidates=batch["candidates"],
                freq=freq, counts=counts, counters=batch["counters"], source=spec["sha256"])
    if spec["kind"] == PAIRS:
        data["pairs"] = [[r["rankGroup"], r["cell"], r["confidence"]] for r in rows]
    elif rows:
        labels = decode(rows, len(batch["fields"]))
        delta = np.nan_to_num(labels.delta)
        data.update(fields=batch["fields"], sum=batch["sum"], squares=batch["squares"],
                    minimum=batch["minimum"], maximum=batch["maximum"],
                    changed=(delta != 0).sum(0).tolist(), sq=(signed_log(delta)**2).sum(0).tolist(),
                    outcomes=[np.bincount(col, minlength=len(CLASSES)).tolist() for col in labels.outcome.T])
    return data


def frequency_table(groups):
    # Each occupied cell gets equal mass. Cap the effect of larger collections
    # by sharing that cell in proportion to square-root effective game counts.
    result = {}
    for stream, cells in groups.items():
        result[stream] = {}
        for cell, sources in cells.items():
            unit = 1 / (len(cells) * sum(sqrt(x) for x in sources.values()))
            result[stream][cell] = {s: unit / sqrt(n) for s, n in sources.items()}
    return result


def column_scaler(sums, squares, decisions, minimum, maximum):
    mean = sums / decisions
    std = np.sqrt(np.maximum(0., squares / decisions - mean**2))
    # Candidate values are signed bytes. Compare exact extrema, as the sum
    # of the per-decision means may accumulate tiny rounding errors.
    inv = np.where(maximum > minimum, 1. / np.maximum(MIN_STD, std), 0.)
    return mean, inv


def scan(root, workers, corpus, schema, mode, check_stop=lambda: None, checkpoint=None):
    destination = root / "statistics.json"
    fingerprint = sha(encode(corpus))
    if destination.is_file():
        plan = read(destination)
        if plan["corpus"] != fingerprint:
            raise ValueError("Changed statistics source")
        return plan
    folder = root / "scan"
    folder.mkdir(exist_ok=True)
    start = time.monotonic()

    def measure(spec):
        path = folder / (spec["key"] + ".json.gz")
        if path.is_file():
            try:
                stats = json.loads(gzip.decompress(path.read_bytes()))
                if stats["source"] == spec["sha256"]:
                    return spec, stats
            except (ValueError, OSError, EOFError, KeyError, zlib.error) as exc:
                print(f"Rebuilding invalid block {path.name}: {exc}", flush=True)
        stats = summarize(workers.block(spec, summary=True), spec)
        guard(folder)
        with atomic(path) as f:
            f.write(gzip.compress(encode(stats), compresslevel=1, mtime=0))
        return spec, stats

    totals, counts, logs = Counter(), Counter(), Counter()
    support = set()
    freq = defaultdict(lambda: defaultdict(Counter))
    ranks = Counter()
    pairs = []
    fields = None
    columns = len(schema["actions"])
    sums = np.zeros(columns)
    squares = np.zeros(columns)
    minimum, maximum = np.full(columns, 128), np.full(columns, -129)
    changes = ss = outcomes = None
    blocks = []
    for i, (spec, data) in enumerate(workers.ordered(measure, corpus["blocks"]), 1):
        check_stop()
        counts.update(data["counts"])
        source = family(spec)
        for key, cell, confidence in data.get("pairs", []):
            ranks[key] += confidence
            pairs.append((key, cell, source, confidence))
        logs.update(data["counters"])
        for stream, cells in data["freq"].items():
            for cell, x in cells.items():
                freq[stream][cell][source] += x
        support.update(data["columns"])
        blocks.append({**spec, "rows": data["decisions"], "columns": sha(encode(data["columns"]))})
        if "fields" in data:
            if fields is None:
                fields = data["fields"]
                changes = np.zeros((3, len(fields)), dtype=np.int64)
                ss = np.zeros_like(changes, dtype=np.float64)
                outcomes = np.zeros((4, len(CLASSES)), dtype=np.int64)
            if data["fields"] != fields:
                raise ValueError("Target schema changed")
            totals.update(decisions=data["decisions"], candidates=data["candidates"])
            sums += data["sum"]
            squares += data["squares"]
            minimum = np.minimum(minimum, data["minimum"])
            maximum = np.maximum(maximum, data["maximum"])
            changes += data["changed"]
            ss += data["sq"]
            outcomes += data["outcomes"]
        if i == 1 or i % 64 == 0 or i == len(corpus["blocks"]):
            progress = dict(phase="scan", block=i, blocks=len(corpus["blocks"]),
                            decisions=totals["decisions"], seconds=round(time.monotonic()-start, 2))
            save(root / "progress.json", progress)
            print(progress, flush=True)
            if checkpoint:
                checkpoint(i)

    for key, cell, source, confidence in pairs:
        freq[RANK][cell][source] += confidence / max(1., ranks[key])
    if mode == FULL and any(len(freq[n]) != STRATA for n in (ANCHOR, BULK)):
        raise ValueError("Incomplete archetype/phase/starting seat balance")
    if (not counts[ANCHOR] or not counts[BULK] or not fields or len(fields) != 24
            or not np.all(outcomes.sum(1) == totals["decisions"])):
        raise ValueError("Missing results or supervision")
    mean, inv = column_scaler(sums, squares, totals["decisions"], minimum, maximum)
    scale = np.sqrt(ss / np.maximum(changes, 1)).clip(min=FEATURE_FLOOR)
    stats = dict(fields=fields, counts=outcomes.tolist(), changed=changes.tolist(), scale=scale.tolist())
    plan = dict(corpus=fingerprint, rankTotals=ranks, blocks=blocks, vocabulary=sorted(support),
                weights=frequency_table(freq), counts=counts,
                mean=mean.tolist(), inverse=inv.tolist(), results=stats, totals=totals, audit=logs)
    save(destination, plan)
    # Only remove intermediate files owned by this manifest, after durability.
    for spec in corpus["blocks"]:
        (folder / (spec["key"] + ".json.gz")).unlink(missing_ok=True)
    return plan
