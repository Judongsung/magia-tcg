"""Single, guarded E16-B calibration pass. Keep A and all frozen features immutable."""
import argparse
from collections import Counter
import hashlib
import math
from pathlib import Path
import resource
import time

import torch
from torch.nn import functional as F

from b_cache import A_HASH, BASE, Positions, SHARDS, digest, load, require, save
from fit import BATCH, DECAY, MICRO, checkpoint, restore
from model import SEED, Residual

RATE = 3e-5
TEMPERATURE = .5
EPOCH = "epoch-1.json"


def weights(rows):
    counts = Counter(r["seed"] for r in rows)
    mass = torch.tensor([1. / counts[r["seed"]] for r in rows], dtype=torch.float64)
    indices = []
    for i, row in enumerate(rows):
        pairs = row["records"]
        for pair in pairs:
            if pair["vote"]:
                left, right = pair["original"], pair["alternative"]
                win, lose = (right, left) if pair["vote"] > 0 else (left, right)
                indices.append((i, win, lose, float(mass[i]) * abs(pair["vote"]) / len(pairs)))
    require(math.isclose(float(mass.sum()), len(counts)), "Bad game mass")

    return mass, indices


def targets(data):
    mass, pairs = weights(data.rows)
    width = max(len(r["records"]) for r in data.rows)
    winner, loser = [torch.zeros((data.size, width), dtype=torch.long) for _ in range(2)]
    weight = torch.zeros_like(winner, dtype=torch.float64)
    used = Counter()
    for i, w, l, value in pairs:
        j = used[i]
        winner[i, j], loser[i, j], weight[i, j] = w, l, value
        used[i] += 1
    require(len(pairs) == 1153 and len(used) == 1152 and len({data.rows[i]["seed"] for i in used}) == 760,
            "Wrong training comparisons")

    return winner, loser, (weight / weight.mean(0).sum()).float(), (mass / mass.mean()).float()


def divergence(reference, scores):
    # Same temperature as the original E13 policy. Padding is masked from both distributions.
    masked = reference.isneginf()
    a = F.log_softmax(reference / TEMPERATURE, dim=1).masked_fill(masked, 0.)
    b = F.log_softmax(scores / TEMPERATURE, dim=1).masked_fill(masked, 0.)

    return (a.exp() * (a-b)).sum(1)


def objective(reference, scores, target):
    w, l, rank, mass = target
    margin = scores.gather(1,w) - scores.gather(1,l)
    pair = (F.softplus(-margin) * rank).sum(1)
    kl = divergence(reference.double(), scores.double()) * mass

    return pair, kl


def update(net, opt, fixed, data, labels, batch):
    opt.zero_grad(set_to_none=True)
    losses = torch.zeros(2, dtype=torch.float64)
    for ids in batch.split(MICRO):
        features, pad = data.batch(ids)
        with torch.no_grad():
            reference = pad(fixed(*features))
        scores = pad(net(*features))
        pair, kl = objective(reference, scores, [t[ids] for t in labels])
        terms = torch.stack([pair.sum(), kl.sum()]) / len(batch)
        require(torch.isfinite(terms).all(), "Non-finite loss")
        terms.sum().backward()
        losses += terms.detach()
    norm = torch.linalg.vector_norm(torch.stack([p.grad.norm() for p in net.parameters()]))
    require(torch.isfinite(norm) and norm > 0, "Non-finite or zero gradient")
    opt.step()

    return dict(rank=float(losses[0]), kl=float(losses[1]), gradient=float(norm))


def fresh(path):
    net = Residual.load(path, BASE).train()

    return net, torch.optim.AdamW(net.parameters(), lr=RATE, weight_decay=DECAY)


def smoke(path, fixed, data, labels, run):
    # Test both preference directions on real examples before making any full-data update.
    which = (labels[2].sum(1) > 0).nonzero().flatten()[:MICRO]
    features, pad = data.batch(which)
    original = pad(fixed(*features))
    probe = original.clone().requires_grad_()
    target = [t[which] for t in labels]
    pair, kl = objective(original, probe, target)
    grad, = torch.autograd.grad((pair+kl).sum(), probe)
    w, l, rank, _ = target
    valid = rank > 0
    require((grad.gather(1,w)[valid] < 0).all() and (grad.gather(1,l)[valid] > 0).all()
            and (w[valid] > l[valid]).any() and (w[valid] < l[valid]).any() and kl.abs().max() == 0,
            "Wrong gradient direction")
    net, opt = fresh(path)
    before = pair.mean().item()
    first = update(net, opt, fixed, data, labels, which)
    key = {"stage": "smoke", "a": A_HASH}
    dest = run / "probe.pt"
    checkpoint(dest, key, net, opt, which, 1, 0.)
    net.export(run / "probe.json", BASE)
    loaded = Residual.load(run / "probe.json", BASE)
    second, opt2 = fresh(path)
    step, _ = restore(dest, key, second, opt2, which)
    with torch.no_grad():
        after = pad(loaded(*features))
        require(step == 1 and torch.equal(after, pad(second(*features))) and torch.equal(after, pad(net(*features))),
                "Probe export or restore")
        loss = objective(original, after, target)[0].mean().item()
        require(loss < before, "No improvement on gradient probe")
    for m, o in ((net, opt), (second, opt2)):
        update(m, o, fixed, data, labels, which)
    require(all(torch.equal(x, y) for x,y in zip(net.parameters(),second.parameters(),strict=True)), "Restart drift")

    return dict(cases=len(which), before=before, after=loss, first=first, restart=True)


def train(path, run):
    start = time.monotonic()
    require(digest(path) == A_HASH, "Wrong A")
    rows, inputs = load(run)
    data = Positions(rows, inputs, "train")
    require(data.size == 20829, "Not the training split")
    labels = targets(data)
    fixed = Residual.load(path, BASE).requires_grad_(False)
    torch.manual_seed(SEED)
    probe = run / "probe"
    probe.mkdir()
    result = smoke(path, fixed, data, labels, probe)
    print(result, flush=True)
    save(probe / "result.json", result)
    torch.manual_seed(SEED)
    net, opt = fresh(path)
    require(all(torch.equal(p,q) for p,q in zip(fixed.parameters(),net.parameters(),strict=True)), "Not initialized at A")
    dest = run / "model"
    dest.mkdir()
    order = torch.randperm(data.size, generator=torch.Generator().manual_seed(SEED))
    config = dict(a=A_HASH, base=BASE, seed=SEED, batch=BATCH, micro=MICRO, rate=RATE, decay=DECAY,
                  rank=1, kl=1, temperature=TEMPERATURE, epochs=1, torch=str(torch.__version__),
                  order=hashlib.sha256(order.numpy().tobytes()).hexdigest(), code=digest(Path(__file__)),
                  data=[digest(run/f"e13-{i}.json") for i in range(SHARDS)])
    steps = []
    then = time.monotonic()
    for batch in order.split(BATCH):
        steps.append(update(net,opt,fixed,data,labels,batch))
    elapsed = time.monotonic() - then
    checkpoint(dest / "progress.pt", config, net, opt, order, len(steps), elapsed)
    model = dest / EPOCH
    net.export(model, BASE)
    saved = Residual.load(model, BASE)
    require(all(torch.equal(x,y) for x,y in zip(net.parameters(),saved.parameters(),strict=True)), "Bad B export")
    require(digest(path) == A_HASH, "A changed")
    info = dict(config=config, steps=steps, seconds=elapsed, wall=time.monotonic()-start,
                peakKiB=resource.getrusage(resource.RUSAGE_SELF).ru_maxrss, sha256=digest(model))
    save(dest / "metrics.json", info)
    print("B", len(steps), elapsed, info["sha256"])


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("a", type=Path)
    parser.add_argument("run", type=Path)
    args = parser.parse_args()
    train(args.a, args.run)
