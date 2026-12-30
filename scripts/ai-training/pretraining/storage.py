"""Crash-safe publication. A committed checkpoint is its payload plus its digest."""
import hashlib
import json
import os
import re
import shutil
import tempfile
from contextlib import contextmanager
from pathlib import Path

MIB = 1024 ** 2
HEADROOM = 768 * MIB
TEMP_PREFIX = ".e36-writing-"
FORMAT = "e36-v1"


class Paused(Exception):
    """A clean stop between durable work units."""


def clean_partials(folder):
    for path in folder.glob(TEMP_PREFIX + "*"):
        if path.is_file() and not path.is_symlink():
            path.unlink()


def sha(data):
    return hashlib.sha256(data).hexdigest()


def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def read(path):
    return json.loads(path.read_bytes())


def encode(data):
    return json.dumps(data, ensure_ascii=False, allow_nan=False, separators=(",", ":")).encode()


def checked(path, expected):
    if digest(path) != expected:
        raise ValueError(f"Checksum mismatch: {path}")
    return path


def guard(folder, required=0):
    if shutil.disk_usage(folder).free < required + HEADROOM:
        raise OSError(f"Insufficient disk space in {folder}; preserve existing checkpoints")


def sync_folder(folder):
    if os.name == "posix":
        fd = os.open(folder, os.O_DIRECTORY)
        try:
            os.fsync(fd)
        finally:
            os.close(fd)


@contextmanager
def atomic(path):
    path.parent.mkdir(exist_ok=True, parents=True)
    with tempfile.NamedTemporaryFile(dir=path.parent, prefix=TEMP_PREFIX, delete=False) as f:
        tmp = Path(f.name)
    try:
        with tmp.open("wb") as out:
            yield out
            out.flush()
            os.fsync(out.fileno())
        os.replace(tmp, path)
        sync_folder(path.parent)
    finally:
        tmp.unlink(missing_ok=True)


def save(path, data):
    with atomic(path) as stream:
        stream.write(encode(data))


def claim(path, spec):
    """Never silently repurpose an experiment directory for a different input."""
    if path.exists():
        if read(path) != spec:
            raise ValueError(f"Experiment identity mismatch: {path}")
    else:
        save(path, spec)


@contextmanager
def exclusive(root):
    root.mkdir(exist_ok=True, parents=True)
    # The kernel releases the lock even on SIGKILL. A leftover pid file alone
    # must not obstruct a legitimate retry.
    with (root / ".lock").open("a+b") as lock:
        lock.seek(0)
        if os.name == "posix":
            import fcntl
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        else:
            import msvcrt
            msvcrt.locking(lock.fileno(), msvcrt.LK_NBLCK, 1)
        yield


class Checkpoints:
    """Keep the last two committed generations per stage. Never use unverified data."""
    def __init__(self, folder, signature):
        self.folder = folder
        self.signature = signature
        self.folder.mkdir(parents=True, exist_ok=True)
        claim(folder / "identity.json", dict(format=FORMAT, signature=signature))
        clean_partials(folder)
        for orphan in folder.glob("step-????????.pt"):
            if re.fullmatch(r"step-\d{8}", orphan.stem) and not orphan.with_suffix(".json").exists():
                orphan.unlink()

    def receipts(self):
        return sorted((p for p in self.folder.glob("step-????????.json")
                       if re.fullmatch(r"step-\d{8}", p.stem)), reverse=True)

    def receipt(self, step):
        path = self.folder / f"step-{step:08d}.json"
        marker = read(path)
        if marker["step"] != step or marker["signature"] != self.signature:
            raise ValueError(f"Unexpected receipt: {path}")
        checked(path.with_suffix(".pt"), marker["sha256"])
        return marker

    def publish(self, state):
        import torch

        step = state["step"]
        name = f"step-{step:08d}"
        receipt = self.folder / (name + ".json")
        data = receipt.with_suffix(".pt")
        if receipt.exists():
            raise ValueError("Cannot overwrite a committed step")
        last = self.receipts()
        if last and last[0].name >= receipt.name:
            raise ValueError("Refusing out-of-order checkpoint")
        size = last[0].with_suffix(".pt").stat().st_size if last else 0
        guard(self.folder, max(64 * MIB, 2 * size))
        with atomic(data) as f:
            torch.save(dict(signature=self.signature, state=state), f)
        marker = dict(signature=self.signature, step=step, sha256=digest(data), bytes=data.stat().st_size)
        save(receipt, marker)
        # Remove only older files created by this stage after durable publication.
        for old in self.receipts()[2:]:
            old.with_suffix(".pt").unlink(missing_ok=True)
            old.unlink()
        return marker

    def load(self):
        import torch
        errors = []
        invalid = []
        for receipt in self.receipts():
            try:
                spec = self.receipt(int(receipt.stem[5:]))
                path = receipt.with_suffix(".pt")
                item = torch.load(path, map_location="cpu", weights_only=True)
                if item["signature"] != self.signature or item["state"]["step"] != spec["step"]:
                    raise ValueError("Payload identity mismatch")
            except (OSError, ValueError, KeyError, RuntimeError, EOFError, TypeError) as exc:
                invalid.append(receipt)
                errors.append(f"{receipt}: {exc}")
                continue
            if errors:
                # A broken newer receipt must never evict the last good file.
                for broken in invalid:
                    os.replace(broken, broken.with_suffix(".broken"))
                sync_folder(self.folder)
                print("Recovering from previous checkpoint", receipt, errors, flush=True)
            return item["state"]
        if errors:
            raise ValueError("No valid checkpoint: " + str(errors))
        return None
