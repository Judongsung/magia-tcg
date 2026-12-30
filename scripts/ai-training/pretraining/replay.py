"""Bounded, ordered Node replay workers. Every request is an independent block."""
from collections import Counter, defaultdict, deque
from concurrent.futures import ThreadPoolExecutor
import gzip
import json
from pathlib import Path
import subprocess
import threading

from .storage import encode, sha

TIMEOUT = 600
BRIDGE = Path(__file__).with_name("bridge.mjs")


class Replays:
    def __init__(self, root, workers):
        self.root = root
        self.workers = workers
        self.closed = False
        self.lock = threading.Lock()
        self.local = threading.local()
        self.processes = []

    def __enter__(self):
        self.pool = ThreadPoolExecutor(self.workers)
        return self

    def __exit__(self, *_):
        with self.lock:
            self.closed = True
            for proc in self.processes:
                if proc.poll() is None:
                    proc.terminate()
        self.pool.shutdown(cancel_futures=True)
        for proc in self.processes:
            try:
                proc.wait(timeout=10)
            except subprocess.TimeoutExpired:
                proc.kill()
                proc.wait()
            proc.stdout.close()
            try:
                proc.stdin.close()
            except BrokenPipeError:
                pass

    def request(self, payload):
        if not hasattr(self.local, "node"):
            with self.lock:
                if self.closed:
                    raise RuntimeError("Worker pool stopped")
                proc = subprocess.Popen(["node", str(BRIDGE)], stdin=subprocess.PIPE, stdout=subprocess.PIPE)
                self.processes.append(proc)
                self.local.node = proc
        node = self.local.node
        node.stdin.write(payload + b"\n")
        node.stdin.flush()
        raw = node.stdout.readline()
        if not raw:
            raise RuntimeError(f"Replay worker exited: {node.poll()}")
        return json.loads(raw)

    def schema(self):
        return self.pool.submit(self.request, b'{"schema":true}').result(timeout=TIMEOUT)

    def block(self, spec, summary=False):
        try:
            raw = (self.root / (spec["key"] + ".gz")).read_bytes()
            if sha(raw) != spec["sha256"]:
                raise ValueError("Corrupt replay block")
            games = gzip.decompress(raw)
            batch = self.request(b'{"summary":' + encode(summary) + b',"games":' + games + b'}')
            if batch["decisions"] != len(batch["records"]):
                raise ValueError("Inconsistent row count")
            return batch
        except Exception as error:
            raise RuntimeError(f"Replay failed in {spec['source']} block {spec['key']}") from error

    def ordered(self, fn, jobs):
        pending = deque()
        try:
            for item in jobs:
                pending.append(self.pool.submit(fn, item))
                if len(pending) >= self.workers + 1:
                    yield pending.popleft().result(timeout=TIMEOUT)
            while pending:
                yield pending.popleft().result(timeout=TIMEOUT)
        finally:
            for job in pending:
                job.cancel()


def load_players(path, schema):
    """Only numeric, player-selected examples are admitted. Never decode raw saves here."""
    if path is None:
        return None
    with gzip.open(path) as stream:
        data = json.load(stream)
    rows = data["records"]
    if (data["format"] != "player-only-v1" or data["catalog"] != schema["catalog"]
            or data["definitionHash"] != schema["definitionHash"] or data["decisions"] != len(rows)
            or not rows or not all(len(v) == 64 for v in data["reserved"])):
        raise ValueError("Player export schema mismatch")
    keys = {"index", "deck", "cell", "selected", "count", "response", "restored", "packet"}
    games = {}
    for r in rows:
        if (set(r) != keys or not 0 <= r["selected"] < r["count"] or r["count"] < 2
                or games.setdefault(r["index"], r["deck"]) != r["deck"]):
            raise ValueError("Unexpected player label")
    if len(games) != data["games"] or len(set(games.values())) != data["decks"]:
        raise ValueError("Unexpected player grouping")
    return data


def player_weights(data):
    # Balance phase/initiative first, deck within that, then distinct games.
    rows = data["records"]
    decks, games = defaultdict(set), defaultdict(set)
    sizes = Counter()
    for r in rows:
        cell, deck, game = r["cell"], r["deck"], r["index"]
        decks[cell].add(deck)
        games[cell, deck].add(game)
        sizes[cell, game] += 1
    for r in rows:
        cell, deck, game = r["cell"], r["deck"], r["index"]
        r["policy"] = 1 / (len(decks)*len(decks[cell])*len(games[cell, deck])*sizes[cell, game])
