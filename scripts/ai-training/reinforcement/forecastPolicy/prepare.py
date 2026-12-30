"""Recover only the pinned E33 encoder, forecast weights and disjointness ledger."""
import argparse
import hashlib
import io
import json
from pathlib import Path
import subprocess
import tarfile
import zipfile

import numpy as np

ARCHIVE = Path("temp/e33-a-552b816-research.zip")
ARCHIVE_SHA = "894e11b032a527de036db609f425d6b8bea1bb67d055d7df7584a97b73e50352"
RESERVATIONS = Path("datasets/league/league-b-main-552b816/league-b-main-552b816-010.tar.zst")
RESERVATIONS_SHA = "cdd36f702310b304f91aba185d485c5998522a6dc816809ada6d5d3b18ce3c05"
LEDGER_SHA = "3a2c858a7d7773d216e2d89d1b8b9acaded5f7ae4b41e84007299455d14a5981"
ENCODER = ("features.ts", "adapter.ts", "pool.ts", "attention.ts", "policy.mjs")
FILES = ("models/B.json", "models/episodes.npz", "results/tactics.json",
         "results/validation-input.jsonl", "results/validation-scores.jsonl", "results/turns.jsonl")
DECOMPRESS = """const fs=require('node:fs'),z=require('node:zlib');
process.stdout.write(z.zstdDecompressSync(fs.readFileSync(process.argv[1]),{maxOutputLength:128*1024*1024}))"""


def digest(data):
    return hashlib.sha256(data).hexdigest()


def write(path, data):
    path.parent.mkdir(exist_ok=True, parents=True)
    with path.open("xb") as stream:
        stream.write(data)


def prepare(root):
    if root.parent != Path("temp") or root.exists():
        raise ValueError("Choose a new, direct child of temp for the experiment")
    if digest(ARCHIVE.read_bytes()) != ARCHIVE_SHA or digest(RESERVATIONS.read_bytes()) != RESERVATIONS_SHA:
        raise ValueError("Unexpected E33 archive or league ledger")
    raw = subprocess.run(["node", "-e", DECOMPRESS, str(RESERVATIONS)], check=True, stdout=subprocess.PIPE).stdout
    with tarfile.open(fileobj=io.BytesIO(raw)) as tar:
        ledger = tar.extractfile("archive/reserved.json").read()
    if digest(ledger) != LEDGER_SHA:
        raise ValueError("Changed reservations")
    with zipfile.ZipFile(ARCHIVE) as archive:
        files = {name: archive.read(name) for name in (*FILES, *("code/" + f for f in ENCODER))}
        with np.load(io.BytesIO(files["models/episodes.npz"]), allow_pickle=False) as arrays:
            if arrays["weight"].shape != (32, 87) or arrays["bias"].shape != (87,):
                raise ValueError("Expected E33 EpisodeHead")
            data = {k: arrays[k].tolist() for k in arrays.files}
    files["forecast.json"] = json.dumps(data, allow_nan=False).encode()
    files["reserved.json"] = ledger
    for name, data in files.items():
        write(root / name, data)
    write(root / "inputs.json", json.dumps({name: digest(data) for name, data in files.items()}).encode())


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("folder", type=Path)
    prepare(parser.parse_args().folder)
