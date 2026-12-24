"""Attach an existing DAE tensor layout to the local SQLite catalog without copying vectors."""
import argparse
import json
from pathlib import Path
import sqlite3
import sys

import numpy as np

TRAINING = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(TRAINING / "reinforcement"), str(TRAINING)]
from dae.dataset import archive, load_dataset, FEATURES, INDEX, MANIFEST
from dae.encode import COMPLETE, SOURCE
from optimizer import checksum
from value_data import TRAIN, VALIDATION

ENCODED = "encoded"
INPUTS = "inputs"
DECISION_KEYS = ("owner", "turn", "selected", "sampled", "outOfTurn")


def games(db, source):
    lookup = {}
    for collection in source["sources"]:
        dataset = db.execute("""
            SELECT id,policy_hash,catalog_hash,temperature FROM datasets WHERE schedule_hash=?
        """, (collection["schedule"],)).fetchone()
        if not dataset or dataset[1:] != (source["policy"], source["catalog"], source["temperature"]):
            raise ValueError("Missing or incompatible self-play schedule " + collection["schedule"])
        blocks = db.execute("SELECT digest FROM batches WHERE dataset_id=? ORDER BY first_match", (dataset[0],))
        if [r[0] for r in blocks] != collection["blocks"]:
            raise ValueError("Self-play block checksums differ from the DAE source")
        rows = db.execute("""
            SELECT f.seed, m.starter, m.id, coalesce(m.winner,-1), p.split
            FROM fixtures f JOIN matches m ON m.fixture_id=f.id
            JOIN partitions p ON p.fixture_id=f.id AND p.experiment='dae'
            WHERE f.dataset_id=?
        """, (dataset[0],)).fetchall()
        if len(rows) != collection["count"]:
            raise ValueError("Incomplete self-play dataset")
        for seed, first, *details in rows:
            if (seed, first) in lookup:
                raise ValueError("Ambiguous seed across DAE sources")
            lookup[seed, first] = details

    return lookup


def mapping(db, source, index, decisions):
    lookup = games(db, source)
    rows = []
    for i, seed in enumerate(index["seeds"]):
        first = int(index["first"][i])
        game = lookup.pop((int(seed), first), None)
        split = TRAIN if index["train"][i] else VALIDATION
        if not game or game[1:] != [index["winners"][i], split]:
            raise ValueError(f"Incorrect DAE game, outcome or split at index {i}")
        start, n = int(index["starts"][i]), int(index["sizes"][i])
        actual = db.execute("""
            SELECT owner,turn,selected,sampled,off_turn FROM decisions WHERE match_id=? ORDER BY decision_no
        """, (game[0],)).fetchall()
        if not np.array_equal(actual, decisions[start:start+n]):
            raise ValueError(f"Decision sequence mismatch for game {game[0]}")
        rows.append((game[0], i, start, n))
    if lookup:
        raise ValueError("DAE index omits games")

    return rows


def link(db, folder):
    encoded, inputs = folder / ENCODED, folder / INPUTS
    cache = archive(encoded)
    data, index, _ = load_dataset(cache, inputs)
    metadata = json.loads((inputs / MANIFEST).read_bytes())
    files = {encoded / COMPLETE: cache.digest, encoded / SOURCE: checksum(encoded / SOURCE),
             inputs / MANIFEST: checksum(inputs / MANIFEST), inputs / FEATURES: metadata["features"],
             inputs / INDEX: metadata["index"]}
    blocks = []
    for marker in cache.markers:
        path = encoded / f"block-{marker['offset']}.npz"
        if checksum(path) != marker["digest"]:
            raise ValueError(f"Corrupt DAE block {path}")
        files[path] = marker["digest"]
        with np.load(path) as block:
            span = slice(marker["offset"], marker["offset"] + marker["count"])
            for field in ("seeds", "first", "train", "winners", "sizes"):
                if not np.array_equal(block[field], index[field][span]):
                    raise ValueError(f"Inconsistent DAE {field} in {path}")
            blocks.append(np.column_stack([block[k] for k in DECISION_KEYS]))
    decisions = np.concatenate(blocks)
    if not np.array_equal(decisions[:, 0], index["owner"]):
        raise ValueError("DAE decision owners differ from the input index")

    relative = folder.resolve().relative_to(Path.cwd()).as_posix()
    with db:
        db.execute("BEGIN IMMEDIATE")
        rows = mapping(db, cache.source, index, decisions)
        expected = sorted((p.relative_to(folder).as_posix(), digest) for p, digest in files.items())
        previous = db.execute("SELECT id,folder,width FROM archives WHERE digest=?", (cache.digest,)).fetchone()
        if previous:
            stored = db.execute("SELECT file,digest FROM artifacts WHERE archive_id=? ORDER BY file", (previous[0],))
            linked = db.execute("""
                SELECT match_id,game_index,row_start,row_count FROM game_rows WHERE archive_id=? ORDER BY game_index
            """, (previous[0],))
            if previous[1:] != (relative, data.shape[1]) or stored.fetchall() != expected or linked.fetchall() != rows:
                raise ValueError("Layout changed for an existing DAE archive")
        else:
            key = db.execute("INSERT INTO archives VALUES(NULL,?,?,?)", (relative, cache.digest, data.shape[1])).lastrowid
            db.executemany("INSERT INTO artifacts VALUES(?,?,?)", ((key, *r) for r in expected))
            db.executemany("INSERT INTO game_rows VALUES(?,?,?,?,?)", ((key, *r) for r in rows))

    return dict(archive=relative, games=len(rows), decisions=len(data), width=data.shape[1], reused=bool(previous))


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("folder", type=Path)
    parser.add_argument("--db", type=Path, default=Path("datasets/catalog.sqlite"))
    args = parser.parse_args()
    database = sqlite3.connect(args.db.resolve().as_uri() + "?mode=rw", uri=True)
    try:
        database.execute("PRAGMA foreign_keys=ON")
        print(json.dumps(link(database, args.folder)))
    finally:
        database.close()
