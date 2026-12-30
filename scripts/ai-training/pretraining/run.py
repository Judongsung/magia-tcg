"""One E12 cold start, a whole-game pass, then two matched continuations."""
from argparse import ArgumentParser
from collections import Counter
from math import ceil, cos, pi
from pathlib import Path
import platform
import signal
import subprocess
import time

import numpy as np
import torch

from .corpus import FULL, PILOT, SMOKE, prepare
from .model import LAYERS, Policy
from .parity import sample, verify
from .recovery import EVALUATION, completed, snapshot
from .replay import Replays, load_players, player_weights
from .statistics import scan
from .storage import FORMAT, Checkpoints, Paused, claim, clean_partials, digest, encode, exclusive, guard, read, save, sha
from .phases import AI, BASIC, HUMAN, JOINT, PARENT, READY, SCAN, STAGES
from .streams import batches, remap, steps

COOL = .0001
WARMUP = .05
SAVE_STEPS = 32
SAVE_SECONDS = 180
ARCHIVE_SECONDS = 1800
FORK_LIMIT = 4
PAUSE_STATUS = 75
HERE = Path(__file__).resolve().parent


def rate(stage, step, schedule):
    if stage in (AI, HUMAN):
        return COOL
    i = step + (schedule[BASIC] if stage == JOINT else 0)
    total = schedule[BASIC]+schedule[JOINT]
    warm = ceil(WARMUP*total)
    if i < warm:
        return LAYERS.rate*(i+1)/warm
    decay = (i-warm)/max(1, total-warm-1)
    return COOL + (LAYERS.rate-COOL)*(1+cos(pi*decay))/2


def code_digest():
    base = HERE.parents[2]
    paths = [p for name in ("src", "scripts/ai-training", "scripts/ai-simulation")
             for p in (base / name).rglob("*") if p.suffix in (".py", ".mjs", ".ts", ".json")
             and not p.name.startswith("test_") and p.name not in ("evaluate.mjs", "results.py")]
    return sha(encode([(p.relative_to(base).as_posix(), sha(p.read_bytes().replace(b"\r\n", b"\n")))
                       for p in sorted(paths)]))


def signature(args, schema):
    # Resume only with the same feature extractor, optimizer, corpus and
    # numerical environment. Save cadence, job time limit and paths may vary.
    evaluation = args.output/EVALUATION
    if args.mode != SMOKE:
        fixed = read(evaluation)
        seeds = {f["seed"] for f in fixed["fixtures"]}
        if len(seeds) != 288 or len(fixed["fixtures"]) != 288 or fixed["catalog"] != schema["catalog"]:
            raise ValueError("Reserve 288 paired evaluation fixtures before training")
    return dict(format=FORMAT, evaluation=digest(evaluation) if evaluation.exists() else None,
                code=code_digest(), schema=sha(encode(schema)), mode=args.mode,
                corpus=digest(args.source / "manifest.json"), player=digest(args.player) if args.player else None,
                batch=args.micro, threads=args.threads, python=platform.python_version(),
                numpy=np.__version__, torch=str(torch.__version__),
                node=subprocess.check_output(["node", "--version"]).decode().strip())


def restore(net, optimizer, state):
    net.load_state_dict(state["model"], strict=True)
    optimizer.load_state_dict(state["optimizer"])
    torch.set_rng_state(state["torch"])


def backup(root, stage, step, force):
    index = root / "recovery.json"
    now = time.time()
    slot = 0
    if index.exists():
        try:
            previous = read(index)
            if previous["slot"] not in (0, 1):
                raise ValueError("Invalid backup slot")
            slot = 1 - previous["slot"]
            if not force and 0 <= now - previous["timestamp"] < ARCHIVE_SECONDS:
                return
        except (OSError, ValueError, KeyError, TypeError) as exc:
            print("Invalid backup index, retaining most recent slot:", exc, flush=True)
            slots = [root / f"recovery-{i}.zip" for i in (0, 1)]
            slot = min(range(2), key=lambda i: slots[i].stat().st_mtime if slots[i].exists() else -1)
    path = root / f"recovery-{slot}.zip"
    try:
        content = snapshot(root, path, stage, step)
        save(index, dict(stage=stage, step=step, slot=slot, file=path.name,
                         timestamp=now, sha256=content, bytes=path.stat().st_size))
    except OSError as exc:
        # A local checkpoint has already been committed. Do not let a temporary
        # archive write failure destroy it or discard the prior Drive export.
        print("BACKUP ERROR; local checkpoint committed:", exc, flush=True)
        if force:
            raise


def check_order(root, stage, order):
    if stage == HUMAN and read(root / AI / "complete.json")["order"] != order:
        raise ValueError("AI and human continuations used different AI batches")


def train_stage(args, workers, plan, net, player, stage, schedule, identity, stopping, witnesses):
    n = schedule[stage]
    root = args.output
    directory = root / stage
    parent = None
    if stage in PARENT:
        parent = root / PARENT[stage]
    parent_hash = digest(parent / "complete.json") if parent else None
    stamp = sha(encode([identity, stage, parent_hash, n]))
    store = Checkpoints(directory, stamp)
    complete = directory / "complete.json"
    if complete.exists():
        data = completed(directory)
        if data["signature"] != stamp or data["step"] != n:
            raise ValueError("Wrong completed stage")
        check_order(root, stage, data["order"])
        return True

    optimizer = net.optimizer()
    recovered = store.load()
    if not recovered and parent:
        prior = Checkpoints(parent, completed(parent)["signature"]).load()
        if not prior or prior["step"] != schedule[PARENT[stage]]:
            raise ValueError("Parent fork point unavailable")
        restore(net, optimizer, prior)
    if recovered:
        restore(net, optimizer, recovered)
    state = recovered or dict(step=0, totals={}, seconds=0., rows=0, order="")
    first = state["step"]
    if not 0 <= first <= n:
        raise ValueError("Bad resume offset")
    if not args.quiet:
        print(f"{stage} starting at {first}/{n}", flush=True)
    totals = Counter(state["totals"])
    started = last = time.monotonic()
    elapsed = state["seconds"]
    positions = state["rows"]
    order = state["order"]
    milestones = {ceil(n*i/FORK_LIMIT) for i in range(1, FORK_LIMIT)}
    receipt = None

    def publish(step, paused):
        now = time.monotonic()
        snap = dict(step=step, totals=dict(totals), rows=positions, seconds=elapsed+now-started, order=order,
                    torch=torch.get_rng_state(), model=net.state_dict(), optimizer=optimizer.state_dict())
        info = store.publish(snap)
        speed = positions/max(snap["seconds"], .01)
        progress = dict(phase=stage, step=step, steps=n, rows=positions, rowsPerSecond=round(speed, 2),
                        paused=paused, checkpoint=info, seconds=round(snap["seconds"], 2),
                        learningRate=optimizer.param_groups[0]["lr"], totals=dict(totals))
        save(root / "progress.json", progress)
        if step < n or paused:
            backup(root, stage, step, paused)
        if not args.quiet:
            print(stage, f"{step}/{n}", positions, "rows", round(speed, 1), "rows/s",
                  "saved", info["sha256"][:12], flush=True)
        return info

    if first == n:
        receipt = store.receipt(n)
    else:
        anchor = [v.detach().clone() for v in net.parameters()]
        stream = batches(workers, plan, player, stage, first, n)
        try:
            for step, rows in enumerate(stream, first+1):
                for group in optimizer.param_groups:
                    group["lr"] = rate(stage, step-1, schedule)
                totals.update(net.update(rows, optimizer, args.micro))
                positions += len(rows)
                # Both tails must see the exact same AI examples in the same order.
                order = sha(encode([order, [(r["key"], r["index"], r.get("step")) for r in rows if "key" in r]]))
                if args.budget:
                    args.budget -= 1
                pause = stopping[0] or args.budget == 0
                milestone = stage == JOINT and step in milestones
                if (pause or milestone or step == n or step % args.save_every == 0
                        or time.monotonic()-last >= SAVE_SECONDS):
                    if milestone:
                        net.export(directory / f"at-{step}.json")
                    receipt = publish(step, pause)
                    last = time.monotonic()
                if pause:
                    return False
        finally:
            stream.close()
        motion = {k: float((v.detach()-a).norm()) for (k, v), a in zip(net.named_parameters(), anchor, strict=True)}
        save(directory / f"movement-from-{first}.json", motion)
    if not receipt or receipt["step"] != n:
        raise RuntimeError("Incomplete training pass")
    check_order(root, stage, order)
    policy = net.export(directory / "policy.json")
    verify(net, directory, {"policy": policy}, witnesses)
    save(complete, dict(receipt, policy=policy, checkpoint=f"step-{n:08d}.pt", rows=positions,
                        totals=totals, order=order, parent=parent_hash))
    if stage != HUMAN:
        backup(root, stage, n, True)
    return True


def run(args):
    stopping = [False]
    def stop(*_):
        stopping[0] = True
    def check_stop():
        if stopping[0]:
            raise Paused

    signal.signal(signal.SIGTERM, stop)
    signal.signal(signal.SIGINT, stop)
    root = args.output
    torch.set_num_threads(args.threads)
    torch.use_deterministic_algorithms(True)
    torch.manual_seed(62031)
    with exclusive(root), Replays(root/"raw", args.workers) as workers:
        guard(root)
        schema = workers.schema()
        spec = signature(args, schema)
        claim(root / "run.json", spec)
        for folder in (root, root / "scan", root / "raw", root / "schema"):
            clean_partials(folder)
        player = load_players(args.player, schema)
        corpus = prepare(args.source, root/"raw", player, schema, args.mode, spec, check_stop)
        stats_file = root / "statistics.json"
        new_scan = not stats_file.exists()

        def checkpoint(block):
            if args.mode == FULL:
                backup(root, SCAN, block, False)

        plan = scan(root, workers, corpus, schema, args.mode, check_stop, checkpoint)
        schedule = steps(plan, player)
        identity = sha(encode([spec, digest(root/"raw"/"corpus.json"), digest(stats_file), schedule]))
        claim(root / "plan.json", dict(schedule=schedule, identity=identity))
        if args.mode != SMOKE and new_scan:
            backup(root, READY, 0, True)
        if player:
            vocab = {sha(k.encode()): i for i, k in enumerate(plan["vocabulary"])}
            missed = remap(player, [vocab.get(k) for k in player["columns"]])
            player_weights(player)
            save(root / "player-audit.json", dict(games=player["games"], decisions=player["decisions"],
                 responses=player["responses"], restored=player["restored"], unknownFields=missed))
        print("Plan", schedule, "examples", plan["counts"], flush=True)
        if args.scan_only or stopping[0]:
            return not stopping[0]
        net = Policy(root, schema, plan)
        witnesses = sample(workers, plan)
        for stage in STAGES:
            check_stop()
            if not train_stage(args, workers, plan, net, player, stage, schedule, identity, stopping, witnesses):
                return False
        outcome = {s: read(root/s/"complete.json") for s in STAGES}
        if not (root / "complete.json").exists():
            backup(root, HUMAN, schedule[HUMAN], True)
        save(root / "complete.json", dict(identity=identity, stages=outcome))
        save(root / "progress.json", dict(phase="complete", identity=identity))
        return True


def main():
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--player", type=Path)
    parser.add_argument("--mode", choices=(SMOKE, PILOT, FULL), required=True)
    parser.add_argument("--threads", type=int, default=2)
    parser.add_argument("--workers", type=int, default=2)
    parser.add_argument("--micro", type=int, default=16)
    parser.add_argument("--save-every", type=int, default=SAVE_STEPS)
    parser.add_argument("--limit-updates", type=int, dest="budget")
    parser.add_argument("--scan-only", action="store_true")
    parser.add_argument("--quiet", action="store_true")
    args = parser.parse_args()
    if min(args.micro, args.workers, args.threads, args.save_every) < 1 or (args.budget is not None and args.budget < 1):
        parser.error("Positive sizes required")
    try:
        return 0 if run(args) else PAUSE_STATUS
    except Paused:
        print("Stopped between work units; resume with the same command", flush=True)
        return PAUSE_STATUS
