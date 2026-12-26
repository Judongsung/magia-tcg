"""E16 stage A. Train one head on the same three permutations and export each epoch."""
import argparse
import hashlib
import json
import math
from pathlib import Path
import resource
import time

import torch
from torch import nn

from cache import MICRO, save
from fit import BATCH, CHECKPOINT, DECAY, RATE, MappedDataset, checkpoint, evaluate, restore, train_step
from model import Residual, SEED, WIDTH, digest
from store import confirm, read_view

EPOCHS = 3
SAVE_STEPS = 100
CONTROL_WIDTH = 32
TOLERANCE = 1e-4
BASE = "a65bae8844613fea45ce2d4bc9a1973e37b3be6896112c19eb16f1a27352811d"
VIEW = "8dbdb3e2c65d3c1f55c24082189a88193dc6eda0c06deedbc33de08517f80efa"


class Control(nn.Module):
    """The existing E12-C last two layers and mean-context projection."""
    @torch.no_grad()
    def __init__(self, model):
        super().__init__()
        second, last = model["layers"][1:]
        self.hidden = nn.Linear(WIDTH, CONTROL_WIDTH)
        self.context = nn.Linear(WIDTH, CONTROL_WIDTH, bias=False)
        self.out = nn.Linear(CONTROL_WIDTH, 1)
        for layer, values in ((self.hidden, second), (self.context, model["context"]), (self.out, last)):
            layer.weight.copy_(torch.tensor(values["weights"]).view_as(layer.weight))
            if layer.bias is not None:
                layer.bias.copy_(torch.tensor(values["bias"]))

    def forward(self, regions, actions, context, scores, owners):
        hidden = torch.relu(self.hidden(actions) + self.context(context)[owners])

        return self.out(hidden).squeeze(-1)

    def export(self, dest, base):
        model = json.loads(base.read_bytes())
        for layer, values in ((self.hidden, model["layers"][1]), (self.context, model["context"]),
                              (self.out, model["layers"][2])):
            values["weights"] = layer.weight.detach().flatten().tolist()
            if layer.bias is not None:
                values["bias"] = layer.bias.detach().tolist()
        save(dest, model)


def permutation(size, epoch):
    return torch.randperm(size, generator=torch.Generator().manual_seed(SEED + epoch))


@torch.no_grad()
def initial_parity(model, data):
    # Flattening padded game batches changes FP32 reduction order in the original small head.
    worst = 0.
    ties = []
    for ids in torch.arange(data.size).split(MICRO):
        features, pad = data.batch(ids)
        result = model(*features)
        if not torch.isfinite(result).all():
            raise ValueError("Nonfinite initial prediction")
        worst = max(worst, float((features[3] - result).abs().max()))
        a, b = pad(features[3]), pad(result)
        for i in (a.argmax(1) != b.argmax(1)).nonzero().flatten().tolist():
            x, y = int(a[i].argmax()), int(b[i].argmax())
            gap = max(float(a[i, x] - a[i, y]), float(b[i, y] - b[i, x]))
            ties.append(dict(position=data.labels[ids[i], :3].tolist(), before=x, after=y, gap=gap))
    if (isinstance(model, Residual) and worst != 0) or worst >= TOLERANCE or any(t["gap"] >= TOLERANCE for t in ties):
        raise ValueError("Initial parity check failed")

    return dict(maxError=worst, ties=ties)


def export(model, base, policy, path):
    with torch.random.fork_rng(devices=[]):
        if isinstance(model, Control):
            model.export(path, base)
            result = Control(json.loads(path.read_bytes()))
        else:
            model.export(path, policy)
            result = Residual.load(path, policy)
    if not all(torch.equal(a, b) for a, b in zip(model.parameters(), result.parameters(), strict=True)):
        raise ValueError("Export changed weights")

    return result.eval()


def run(view, base, output, kind, root, stop=None):
    start = time.perf_counter()
    if digest(view) != VIEW or digest(base) != BASE:
        raise ValueError("Expected the verified E16 train7600-val30 view and frozen E12-C")
    record = read_view(view)
    confirm(record, root, base)
    train = MappedDataset(view, record, "train")
    val = MappedDataset(view, record, "validation")
    del record
    torch.manual_seed(SEED)
    model = Residual() if kind == "regions" else Control(json.loads(base.read_bytes()))
    optimizer = torch.optim.AdamW(model.parameters(), lr=RATE, weight_decay=DECAY)
    per_epoch = math.ceil(train.size / BATCH)
    total = EPOCHS * per_epoch
    if stop is not None and not 0 < stop < total:
        raise ValueError("Expected an intermediate step")
    orders = [permutation(train.size, i) for i in range(EPOCHS)]
    hashes = [hashlib.sha256(order.numpy().tobytes()).hexdigest() for order in orders]
    code = {name: digest(Path(__file__).with_name(name)) for name in ("stage_a.py", "fit.py", "model.py", "store.py")}
    key = dict(kind=kind, policy=BASE, view=VIEW, seed=SEED, batch=BATCH, micro=MICRO, rate=RATE, decay=DECAY,
               epochs=EPOCHS, permutations=hashes, code=code, torch=str(torch.__version__), threads=torch.get_num_threads())
    output.mkdir(parents=True, exist_ok=True)
    path = output / CHECKPOINT
    metrics = output / "metrics.json"
    first, previous = 0, 0.
    if path.exists():
        first, previous = restore(path, key, model, optimizer, orders[0])
        report = json.loads(metrics.read_bytes())
        if report["config"] != key or not 0 <= first <= total or (stop is not None and first >= stop):
            raise ValueError("Incompatible resume")
        for i in range(1, first // per_epoch + 1):
            if digest(output / f"epoch-{i}.json") != report["epochs"][str(i)]["sha256"]:
                raise ValueError("Missing or changed export")
    else:
        if any(output.iterdir()):
            raise ValueError("Expected an empty run directory")
        initial = evaluate(model, val)
        parity = initial_parity(model, val)
        if initial["changed"] != len(parity["ties"]) or abs(initial["loss"][0] - initial["loss"][1]) >= 1e-6:
            raise ValueError("Initial validation mismatch")
        report = dict(config=key, parameters=sum(p.numel() for p in model.parameters()),
                      steps=total, initial=initial, parity=parity, epochs={})
        save(metrics, report)
        checkpoint(path, key, model, optimizer, orders[0], 0, 0.)
    print(kind, "steps", total, "resume", first, "initial", report["initial"], flush=True)
    then = time.perf_counter()
    for i in range(first, total):
        epoch, index = divmod(i, per_epoch)
        if i == first or index == 0:
            batches = orders[epoch].split(BATCH)
        train_step(model, optimizer, train, batches[index], i, total)
        step = i + 1
        boundary = step % per_epoch == 0
        if boundary:
            dest = output / f"epoch-{epoch+1}.json"
            restored = export(model, base, BASE, dest)
            summary = dict(step=step, sha256=digest(dest), validation=evaluate(restored, val),
                           seconds=previous + time.perf_counter()-then,
                           peakKiB=resource.getrusage(resource.RUSAGE_SELF).ru_maxrss)
            report["epochs"][str(epoch+1)] = summary
            save(metrics, report)
            print(kind, "epoch", epoch+1, summary, flush=True)
        if boundary or step % SAVE_STEPS == 0 or step == stop:
            elapsed = previous + time.perf_counter()-then
            checkpoint(path, key, model, optimizer, orders[0], step, elapsed)
            print(kind, step, "/", total, round(elapsed, 2), "s", flush=True)
        if step == stop:
            break
    print("wall", round(time.perf_counter()-start, 2), flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("kind", choices=["regions", "control"])
    parser.add_argument("view", type=Path)
    parser.add_argument("base", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--root", type=Path, default=Path("temp"))
    parser.add_argument("--stop-step", type=int)
    args = parser.parse_args()
    run(args.view, args.base, args.output, args.kind, args.root, args.stop_step)
