"""Deterministic streams. A step index is sufficient to resume in any block."""
from itertools import islice
from math import ceil

import numpy as np

from .corpus import BEAM, PAIRS
from .model import PLAYER_WEIGHT, SEED
from .phases import AI, BASIC, HUMAN, JOINT
from .statistics import ANCHOR, BULK, IMITATE, RANK, weights
from .storage import encode, sha

BATCH = 512
STAGE_SEEDS = {BASIC: 1, JOINT: 2, AI: 3, HUMAN: 3}


def steps(plan, player):
    counts = plan["counts"]
    beam = counts[ANCHOR]
    final = beam + counts.get(RANK, 0) + (player["decisions"] if player else 0)
    return {BASIC: ceil(beam/BATCH), JOINT: ceil((counts[BULK]+beam)/BATCH),
            AI: ceil(final/BATCH), HUMAN: ceil(final/BATCH)}


def remap(batch, indices):
    """Align transient shard-local feature addresses with the frozen vocabulary."""
    missed = 0
    for r in batch["records"]:
        packet = r["packet"]
        state = []
        for token, data in packet["state"]:
            mapped = []
            for i in range(0, len(data), 2):
                column = indices[data[i]]
                if column is None:
                    missed += 1
                else:
                    mapped.extend((column, data[i + 1]))
            if mapped:
                state.append((token, mapped))
        packet["state"] = state
    return missed


def _blocks(plan, role):
    for item in plan["blocks"]:
        if not item["rows"]:
            continue
        stream = RANK if item["kind"] == PAIRS else ANCHOR if item["source"] == BEAM else BULK
        if stream == role:
            yield item


def replay_rows(workers, plan, role, stage_seed, offset):
    columns = {k: i for i, k in enumerate(plan["vocabulary"])}
    blocks = list(_blocks(plan, role))
    rng = np.random.default_rng([SEED, stage_seed, (ANCHOR, BULK, RANK).index(role)])
    rng.shuffle(blocks)
    while blocks and offset >= blocks[0]["rows"]:
        offset -= blocks.pop(0)["rows"]

    def decode(spec):
        batch = workers.block(spec)
        if batch["decisions"] != spec["rows"] or sha(encode(batch["columns"])) != spec["columns"]:
            raise ValueError(f"Replay changed during training: {spec['key']}")
        weights(batch, spec, plan)
        remap(batch, [columns[k] for k in batch["columns"]])
        records = batch["records"]
        for row in records:
            row["key"] = spec["key"]
        np.random.default_rng([SEED, stage_seed, int(spec["key"])]).shuffle(records)
        return records

    for records in workers.ordered(decode, blocks):
        yield from records[offset:]
        offset = 0


def portion(stream, count, step, n):
    length = (step+1)*count//n - step*count//n
    rows = list(islice(stream, length))
    if len(rows) != length:
        raise ValueError("A stream ended before the scheduled boundary")
    return rows


def batches(workers, plan, player, stage, first, n):
    """Uniformly interleave exact full passes without oversampling small sources."""
    seed = STAGE_SEEDS[stage]
    counts = plan["counts"]
    roles = [ANCHOR]
    if stage == JOINT:
        roles.append(BULK)
    if stage in (AI, HUMAN) and counts.get(RANK):
        roles.append(RANK)
    streams = {key: replay_rows(workers, plan, key, seed, first*counts[key]//n) for key in roles}
    if stage == HUMAN and player:
        pool = player["records"].copy()
        np.random.default_rng([SEED, seed]).shuffle(pool)
        people = iter(pool[first*len(pool)//n:])
    try:
        for step in range(first, n):
            rows = []
            for key in roles:
                chunk = portion(streams[key], counts[key], step, n)
                for row in chunk:
                    if key == ANCHOR:
                        row["policy"] = row[IMITATE if stage == JOINT else ANCHOR] * n
                        if stage == BASIC:
                            row["future"] = row[key] * n
                    elif key == BULK:
                        row["future"] = row[key] * n
                        row["policy"] = row.get(IMITATE, 0.) * n
                    else:
                        row["rank"] = row[key] * n
                rows.extend(chunk)
            if stage == HUMAN and player:
                for r in portion(people, len(pool), step, n):
                    rows.append(dict(r, policy=r["policy"] * PLAYER_WEIGHT * n))
            yield rows
    finally:
        for stream in streams.values():
            stream.close()
