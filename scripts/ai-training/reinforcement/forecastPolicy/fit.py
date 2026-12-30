"""One on-policy PPO collection, two matched residual policies, no teacher moves."""
import argparse
from copy import deepcopy
import json
from pathlib import Path
import time

import numpy as np
import torch
from torch import nn

from training.clipped import CLIP, MAX_CLIPPED, REFERENCE_WEIGHT, STOP_KL, objective
from value import CLIP_NORM
from .drift import Drift, stop_before_update
from .records import CLIP_INPUT, INPUTS, LOG_TOLERANCE, OUTPUTS, Rollouts, read, sha

SEED = 823403
EPOCHS = 3
RATE = .001
MICRO_BATCH = 128
HIDDEN = 32
CONTROL = "control"
FORECAST = "forecast"
NAMES = (CONTROL, FORECAST)
VERSION = "e34-episode-policy-v1"
PADDING = -1e4


class Utility(nn.Module):
    def __init__(self):
        super().__init__()
        self.hidden = nn.Linear(INPUTS, HIDDEN, dtype=torch.float64)
        self.out = nn.Linear(HIDDEN, 1, bias=False, dtype=torch.float64)
        nn.init.zeros_(self.out.weight)

    def forward(self, x, forecast):
        if not forecast:
            # Mask after standardization. Both policies start at exactly E33.
            x = x.clone()
            x[:, -OUTPUTS:] = 0.

        return self.out(torch.tanh(self.hidden(x))).squeeze(1)


def pack(batch, ids):
    sizes = np.diff(batch.offsets)[ids]
    col = np.arange(sizes.max())[None, :]
    valid = col < sizes[:, None]
    take = torch.from_numpy(np.where(valid, batch.offsets[ids, None] + col, 0))
    mask = torch.from_numpy((~valid).astype(float)*PADDING)
    chosen = torch.from_numpy(col == batch.selected[ids].numpy()[:, None]).double()

    return take, mask, chosen


def evaluate(net, batch, weights, forecast, temperature, training):
    delta = net(batch.inputs, forecast)
    if not torch.isfinite(delta).all():
        raise ArithmeticError("Non-finite policy scores")
    order = np.argsort(np.diff(batch.offsets), kind="stable")
    measurements = np.empty((len(order), 5))
    losses = []
    for j in range(0, len(order), MICRO_BATCH):
        ids = order[j:j+MICRO_BATCH]
        take, mask, chosen = pack(batch, ids)
        base = batch.old[take]
        logits = base + delta[take]
        terms, ratio, kl = objective(logits, mask, base, chosen, batch.behavior[ids],
                                     batch.reward[ids], temperature, REFERENCE_WEIGHT)
        losses.append(terms @ weights[ids])
        with torch.no_grad():
            diff = (ratio - 1).abs()
            changed = (logits + mask).argmax(1) != (base + mask).argmax(1)
            observations = [kl, ratio - 1 - ratio.log(), diff > CLIP, changed, diff]
            measurements[ids] = torch.stack(observations, 1).numpy()
    loss = torch.stack(losses).sum()
    if not torch.isfinite(loss) or not np.isfinite(measurements).all():
        raise ArithmeticError("Invalid importance ratios")
    if training:
        loss.backward()

    return measurements, float(loss.detach())


def train_epoch(data, groups, scale, nets, optimizers, rng):
    losses = {name: 0. for name in nets}
    for index, i in enumerate(rng.permutation(len(data.blocks))):
        batch, w = data.balanced(i, groups, *scale)
        for name, net in nets.items():
            optimizers[name].zero_grad(set_to_none=True)
            values, loss = evaluate(net, batch, w, name == FORECAST, data.temperature, True)
            violation = stop_before_update(values, w.numpy())
            if violation:
                return dict(steps=index, stop=dict(name=name, batch=int(i), **violation))
            nn.utils.clip_grad_norm_(net.parameters(), CLIP_NORM, error_if_nonfinite=True)
            losses[name] += loss / len(data.blocks)
        # A step is applied to both arms or neither, never just one.
        for optimizer in optimizers.values():
            optimizer.step()

    return dict(steps=len(data.blocks), loss=losses)


def write(path, data):
    b = json.dumps(data, allow_nan=False, separators=(",", ":")).encode()
    with path.open("xb") as f:
        f.write(b)

    return sha(b)


def export(net, name, scale, stamp):
    return dict(version=VERSION, forecast=name == FORECAST, **stamp,
                mean=scale[0].tolist(), inverse=scale[1].tolist(), clip=CLIP_INPUT,
                weights=net.hidden.weight.tolist(), bias=net.hidden.bias.tolist(), out=net.out.weight[0].tolist())


@torch.no_grad()
def witnesses(data, groups, scale, policies):
    # Check the Python to JS handoff on training examples. Never select a checkpoint on test.
    batch, _ = data.balanced(0, groups, *scale)
    scores = {k: batch.old + net(batch.inputs, k == FORECAST) for k, net in policies.items()}
    cases = []
    for i in range(min(64, len(batch.rows))):
        left, right = batch.offsets[i:i+2]
        cases.append({k: s[left:right].tolist() for k, s in scores.items()})

    return cases


def fit(root):
    start = time.monotonic()
    torch.manual_seed(SEED)
    torch.set_num_threads(1)
    data = Rollouts(root)
    out = root / "fit"
    out.mkdir()
    mean, inverse, stats = data.statistics()
    scale = (mean, inverse)
    groups = stats["gamesPerCell"]
    write(out / "stats.json", stats)
    print("training decisions", stats["decisions"], "candidates", stats["candidates"], "strata", len(groups))
    initial = Utility()
    nets = {k: deepcopy(initial) for k in NAMES}
    optimizers = {k: torch.optim.Adam(net.parameters(), lr=RATE, foreach=False) for k, net in nets.items()}
    rng = np.random.default_rng(SEED)
    trace = []
    accepted = None
    selected = 0
    epochs = 1 if data.plan["smoke"] else EPOCHS
    for epoch in range(epochs + 1):
        update = train_epoch(data, groups, scale, nets, optimizers, rng) if epoch else dict(steps=0)
        accum = {k: Drift(groups) for k in nets}
        mass, count = 0., 0
        with torch.no_grad():
            for i in range(len(data.blocks)):
                batch, w = data.balanced(i, groups, *scale)
                count += len(batch.rows)
                mass += float(w.sum())
                for name, net in nets.items():
                    row, _ = evaluate(net, batch, w, name == FORECAST, data.temperature, False)
                    accum[name].add(batch.rows, row, w.numpy())
        if count != stats["decisions"] or abs(mass - len(data.blocks)) > 1e-6:
            raise ValueError("Missing decisions or unbalanced data")
        metrics = {k: v.summary() for k, v in accum.items()}
        trace.append(dict(epoch=epoch, measurements=metrics, **update, seconds=time.monotonic()-start))
        print("epoch", epoch, update, {k: {a: b for a, b in v.items() if a != "strata"}
              for k, v in metrics.items()}, flush=True)
        if epoch == 0:
            if any(m["changed"] or m["maxRatioChange"] >= LOG_TOLERANCE for m in metrics.values()):
                raise ValueError("Initial policies must reproduce the collector")
            continue
        if "stop" in update or not all(m["stable"] for m in metrics.values()):
            break
        accepted = deepcopy(nets)
        selected = epoch
    metadata = dict(seed=SEED, rate=RATE, stepsPerEpoch=len(data.blocks), temperature=data.temperature,
                    ppoClip=CLIP, referenceWeight=REFERENCE_WEIGHT, stopKL=STOP_KL, maxClipped=MAX_CLIPPED,
                    trace=trace, selected=selected, trainSha=data.sha)
    write(out / "report.json", metadata)
    if accepted is None:
        raise ValueError("Neither paired checkpoint can be evaluated under the fixed PPO limits")
    stamp = dict(trainSha=data.sha, epoch=selected, inputs=read(root / "train.json")["inputs"])
    hashes = {k: write(out / (k + ".json"), export(net, k, scale, stamp)) for k, net in accepted.items()}
    hashes["witnesses"] = write(out / "witnesses.json", witnesses(data, groups, scale, accepted))
    write(out / "complete.json", hashes)
    print("paired epoch", selected, "training seconds", round(time.monotonic()-start))


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("root", type=Path)
    fit(parser.parse_args().root)
