"""Transfer one immutable view locally. Retain the printed digest separately."""
import argparse
import hashlib
from pathlib import Path
import shutil
import tarfile
import tempfile

from store import read_view


def sha256(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def pack(view, output):
    record = read_view(view)
    with tarfile.open(output, "x:gz", compresslevel=1) as archive:
        archive.add(view, "view.json", recursive=False)
        for name in record["files"]:
            archive.add(view.parent / name, name, recursive=False)
    print(sha256(output), output.stat().st_size)


def unpack(source, target, expected):
    if sha256(source) != expected:
        raise ValueError("Archive checksum mismatch")
    if target.exists() and (target.is_symlink() or any(target.iterdir())):
        raise ValueError("Expected an empty destination")
    target.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=target.parent) as tmp:
        root = Path(tmp) / "contents"
        root.mkdir()
        with tarfile.open(source, "r|gz") as archive:
            for member in archive:
                if (not member.isfile() or Path(member.name).name != member.name
                        or not (member.name == "view.json" or member.name.endswith(".bin"))):
                    raise ValueError("Unexpected archive entry")
                with archive.extractfile(member) as src, (root / member.name).open("xb") as dst:
                    shutil.copyfileobj(src, dst)
        record = read_view(root / "view.json")
        if set(p.name for p in root.iterdir()) != {"view.json", *record["files"]}:
            raise ValueError("Unexpected pair set")
        root.rename(target)
    print("Restored games", len(record["games"]))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("destination", type=Path)
    parser.add_argument("--restore", metavar="SHA256")
    args = parser.parse_args()
    if args.restore:
        unpack(args.source, args.destination, args.restore)
    else:
        pack(args.source, args.destination)

