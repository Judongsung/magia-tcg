"""Portable snapshots containing no recorded games, example rows or access credentials."""
import re
from pathlib import Path
from zipfile import ZIP_STORED, ZipFile

from .storage import atomic, checked, digest, encode, guard, MIB, read, sync_folder
from .phases import READY, SCAN, STAGES

# Never include per-game data or a personal replay export. Rebuild the raw
# blocks from the immutable input manifest in exactly the same order.
COMMON = ("run.json", "statistics.json", "plan.json")
EVALUATION = "evaluation.json"
MAX_BYTES = 512 * MIB
MAX_MANIFEST = 4 * MIB


def completed(folder):
    data = read(folder / "complete.json")
    name = f"step-{data['step']:08d}.pt"
    if data["checkpoint"] != name or data["signature"] != read(folder / "identity.json")["signature"]:
        raise ValueError("Wrong completed checkpoint identity")
    receipt = read((folder/name).with_suffix(".json"))
    if any(data[k] != receipt[k] for k in ("signature", "step", "sha256", "bytes")):
        raise ValueError("Final receipt mismatch")
    checked(folder / name, data["sha256"])
    checked(folder / "policy.json", data["policy"])
    return data


def training_files(root, current, step):
    files = list(COMMON)
    if current not in STAGES:
        raise ValueError("Unknown stage")
    for stage in STAGES:
        folder = root / stage
        if not folder.exists():
            continue
        final = folder / "complete.json"
        if final.exists():
            name = completed(folder)["checkpoint"]
            files.extend([stage+"/policy.json", stage+"/complete.json"])
        elif stage == current:
            name = f"step-{step:08d}.pt"
        else:
            continue
        files.extend(f"{stage}/{p.name}" for p in sorted(folder.glob("at-*.json"))
                     if re.fullmatch(r"at-\d+\.json", p.name) and int(p.stem[3:]) <= int(name[5:-3]))
        if (folder / "parity.json").exists() and final.exists():
            files.append(stage+"/parity.json")
        marker = name[:-3]+".json"
        checked(folder / name, read(folder / marker)["sha256"])
        files.extend(f"{stage}/{s}" for s in ("identity.json", marker, name))
    if f"{current}/step-{step:08d}.pt" not in files:
        raise ValueError("Unpublished checkpoint")
    return files


def snapshot(root, destination, current, step):
    if current == SCAN:
        files = ["run.json", *(f"scan/{i:06d}.json.gz" for i in range(step))]
    elif current == READY:
        files = list(COMMON)
    else:
        files = training_files(root, current, step)
    if (root/EVALUATION).is_file():
        files.append(EVALUATION)
    hashes = {name: digest(root/name) for name in files}
    size = sum((root/name).stat().st_size for name in files)
    if size > MAX_BYTES:
        raise ValueError("Unexpected snapshot size")
    guard(root, size+MAX_MANIFEST)
    with atomic(destination) as f:
        with ZipFile(f, "w", compression=ZIP_STORED) as z:
            for name in files:
                z.write(root/name, name)
            z.writestr("checksums.json", encode(hashes))
    return digest(destination)


def restore(archive, expected, target):
    """Verify a trusted, out-of-band SHA-256 and all members before publication."""
    import json
    import tempfile

    checked(archive, expected)
    if target.exists():
        raise FileExistsError("Restore to a new output directory")
    target.parent.mkdir(parents=True, exist_ok=True)
    with ZipFile(archive) as z:
        if (any(f.compress_type != ZIP_STORED or f.compress_size != f.file_size for f in z.infolist())
                or sum(f.file_size for f in z.infolist()) > MAX_BYTES + MAX_MANIFEST
                or z.getinfo("checksums.json").file_size > MAX_MANIFEST):
            raise ValueError("Invalid snapshot size")
        manifest = json.loads(z.read("checksums.json"))
        scanning = any(k.startswith("scan/") for k in manifest)
        required = {"run.json"} if scanning else set(COMMON)
        if (len(z.namelist()) != len(manifest)+1 or set(z.namelist()) != {*manifest, "checksums.json"}
                or required - manifest.keys()):
            raise ValueError("Incomplete snapshot")
        guard(target.parent, sum(f.file_size for f in z.infolist()))
        with tempfile.TemporaryDirectory(dir=target.parent) as root:
            base = Path(root)/"restored"
            for name, checksum in manifest.items():
                if scanning and name not in ("run.json", EVALUATION):
                    if not re.fullmatch(r"scan/\d{6}\.json\.gz", name):
                        raise ValueError("Invalid scan snapshot member")
                elif name not in COMMON and name != EVALUATION:
                    stage, _, leaf = name.partition("/")
                    if stage not in STAGES or not re.fullmatch(
                            r"(?:complete|identity|policy|parity|at-\d+)\.json|step-\d{8}\.(?:json|pt)", leaf):
                        raise ValueError("Invalid snapshot member")
                with z.open(name) as src, atomic(base/name) as out:
                    while chunk := src.read(MIB):
                        out.write(chunk)
                checked(base/name, checksum)
            if target.exists():
                raise FileExistsError(target)
            base.rename(target)
            sync_folder(target.parent)


if __name__ == "__main__":
    import argparse
    parser = argparse.ArgumentParser(description=restore.__doc__)
    parser.add_argument("archive", type=Path)
    parser.add_argument("sha256")
    parser.add_argument("destination", type=Path)
    args = parser.parse_args()
    restore(args.archive, args.sha256, args.destination)
