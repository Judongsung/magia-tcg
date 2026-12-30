"""Accumulate full-game gradients one compressed shard at a time."""
from collections import Counter
import time

import numpy as np
import torch

from turnDifference.data import TRAIN
from .dataset import Episodes, schedule, TRAIN_SEED
from .objective import EpisodeHead, add_gradients, step_head, trunk_share, OBJECTIVES, TRUNK_SHARE, RATE, WARMUP_STEPS

BLOCK = slice(0, 6)
REST = slice(6, None)
GROUPS = {"secondAndHero": BLOCK, "firstAndAction": REST}
STREAMS = ("board", *OBJECTIVES)


def broaden_support(parameters, observed, entities):
    # Unfreeze only rows with evidence in the new training games. Keep out-of-
    # vocabulary state columns out of both the model and its parameter inventory.
    spec = entities["definitions"]
    records = spec["records"] + spec["options"]
    parts = {j for i in observed["definitions"] for j, v in records[i-1]["features"] if v}
    columns = {j for i in parts for j, v in spec["parts"][i] if v}
    seen = {"object": observed["tokens"], "definition": columns, "state": observed["state"],
            "first.relations": observed["relations"], "second.relations": observed["relations"]}
    additions = {}
    for field in parameters:
        removed = set(field["unobservedRows"]) & seen.get(field["name"], set())
        if removed:
            field["unobservedRows"] = sorted(set(field["unobservedRows"]) - removed)
            additions[field["name"]] = len(removed)

    return additions


def prepare(engine):
    data = Episodes(engine.J, TRAIN)
    if data.counts["eligible"] != 610690 or data.counts["candidates"] != 6414240 or data.games != 7680:
        raise ValueError("Check the E27 training partition")
    reference = engine.read(engine.O / "target-schema.json")
    if data.fields != reference["fields"]:
        raise ValueError("Changed field order")
    stats = data.statistics()
    params = engine.read(engine.O / "parameters.json")
    added = broaden_support(params["arrays"], data.support, engine.entities)
    # E32 uses 80 updates but index 79 has exactly zero learning rate. Assign the
    # entire data pass to the other 79 updates, including the last short shard.
    groups = schedule([r["counts"]["eligible"] for r in data.entries], engine.STEPS - 1)
    plan = dict(seed=TRAIN_SEED, groups=groups, weights=stats, newSupport=added,
                fraction=TRUNK_SHARE, warmup=WARMUP_STEPS)
    engine.save(engine.O / "episodes-order.json", plan)
    engine.save(engine.O / "episodes-parameters.json", params)
    print("E33 episode plan", len(groups), len(data.entries), data.counts, "extra rows", added, flush=True)


class FullPass:
    def __init__(self, engine, epsilon):
        self.engine = engine
        self.data = Episodes(engine.J, TRAIN)
        plan = engine.read(engine.O / "episodes-order.json")
        self.groups = plan["groups"]
        self.stats = plan["weights"]
        self.head = EpisodeHead(self.stats, epsilon)
        self.optimizer = torch.optim.Adam(self.head.parameters(), lr=RATE, foreach=False)
        self.seen = set()
        self.trace = []
        self.cells = Counter()
        self.positions = 0
        self.begin = time.monotonic()
        if (len(self.groups) != engine.STEPS - 1 or plan["fraction"] != TRUNK_SHARE
                or plan["warmup"] != WARMUP_STEPS):
            raise ValueError("Plan or gradient budget changed")

    def step(self, params, step):
        if step == len(self.groups):
            return
        if step != len(self.trace):
            raise ValueError("Unexpected update order")
        count = 0
        unknown = 0
        components = torch.zeros(len(STREAMS), dtype=torch.float64)
        weights = board_weight = 0.
        board_grad = class_grad = 0.
        # These leaves share values only. Do not keep the main backward graph or
        # connect two microbatches. The forecast readout is updated once per group.
        p = [x.detach().requires_grad_(True) for x in params]
        self.optimizer.zero_grad(set_to_none=True)
        steps = len(self.groups)
        for i in self.groups[step]:
            if i in self.seen:
                raise ValueError("Repeated trajectory block")
            for x, y, w, missed in self.data.blocks(self.engine, p, i, self.stats["gamesPerCell"], steps):
                terms = self.head.objective(x, y, w)
                visible = torch.from_numpy(np.isfinite(y.delta)) & self.head.active
                board_weight += float(w[visible.any(2).any(1)].sum())
                # Measure at the selected embeddings without a second trunk backward.
                if step in {0, WARMUP_STEPS, steps // 2, steps - 1}:
                    board_grad += float(torch.autograd.grad(terms[0], x, retain_graph=True)[0].square().sum())
                    class_grad += float(torch.autograd.grad(terms[1:].sum(), x, retain_graph=True)[0].square().sum())
                terms.mean().backward()
                components += terms.detach()
                weights += float(w.sum())
                count += len(w)
                unknown += missed
                del x, terms
            self.seen.add(i)
            self.cells.update(self.data.entries[i]["cells"])
        diagnostics = {key: add_gradients(params[sl], p[sl], trunk_share(step)) for key, sl in GROUPS.items()}
        opt = step_head(self.optimizer, step, steps)
        self.positions += count
        elapsed = time.monotonic() - self.begin
        losses = dict(zip(STREAMS, (components/weights).tolist()))
        losses["board"] = float(components[0]) / board_weight if board_weight else None
        row = dict(step=step, rows=count, seen=self.positions, seconds=elapsed, weight=weights, unknown=unknown,
                   boardWeight=board_weight, losses=losses, gradients=diagnostics, optimizer=opt)
        if board_grad or class_grad:
            row["embeddingGradient"] = dict(board=board_grad**.5, outcomes=class_grad**.5)
        self.trace.append(row)
        self.engine.save(self.engine.O / ("episode-step-%02d.json" % step), row)
        if step < 3 or (step + 1) % 5 == 0 or step + 1 == steps:
            print("E33 full", step + 1, "/", steps, "decisions", self.positions, "elapsed", round(elapsed),
                  "ETA seconds", round(elapsed * (self.stats["decisions"]/self.positions - 1)), flush=True)

    def finish(self):
        if (len(self.seen) != len(self.data.entries) or self.positions != self.stats["decisions"]
                or self.cells != self.data.cells or len(self.trace) != len(self.groups)):
            raise ValueError("Incomplete one-pass training")
        if not np.isclose(sum(r["weight"] for r in self.trace), len(self.groups), atol=1e-8, rtol=0):
            raise ValueError("Wrong aggregate weight")
        self.head.save(self.engine.H / "episodes.npz")
        self.engine.save(self.engine.O / "episode-fit.json", dict(rows=self.positions, cells=self.cells,
            blocks=len(self.seen), updates=len(self.groups), trace=self.trace))
