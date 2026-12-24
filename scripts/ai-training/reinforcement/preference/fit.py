"""Fit the correction using terminal comparisons, with a full-candidate reference penalty."""
import json

import numpy as np
import torch

from network import Adam
from optimizer import checksum
from parity import TOLERANCE
from preference import head
from value import CLIP_NORM, SEED
from value_data import TRAIN, VALIDATION

BATCH = 128
EPOCHS = 10
PATIENCE = 3
RATE = .0003
DECAY = .01
KL_WEIGHT = .002
MASK = -10000.
MODEL = "head.json"
REPORT = "report.json"


def pack(rows, scaling, raw, device):
    size = len(rows)
    lengths = np.array([len(r.logits) for r in rows])
    valid = np.arange(max(lengths)) < lengths[:, None]
    actions = np.zeros((*valid.shape, len(scaling[0][0])), np.float32)
    actions[valid] = head.transform(np.concatenate([r.actions for r in rows]), scaling[0])
    state = head.transform(np.stack([r.shared for r in rows]), scaling[1])
    factors = head.factors(scaling, raw)
    logits = np.full(valid.shape, MASK, np.float32)
    logits[valid] = np.concatenate([r.logits for r in rows])
    direction = np.zeros_like(logits)
    direction[valid] = np.concatenate([r.direction for r in rows])
    weights = np.array([(r.mass * r.weight, r.mass) for r in rows], np.float32)
    arrays = (actions * factors[0], state * factors[1], logits, direction, weights)

    return [torch.from_numpy(x).to(device) for x in arrays]


def losses(params, packed, temperature):
    actions, state, logits, direction, weights = packed
    scores = logits + head.forward(params, actions, state)
    margin = (scores * direction).sum(dim=1)
    # -log sigmoid(winner - loser). A tied outcome contributes only the KL term.
    pair = -torch.log_softmax(torch.stack((margin, margin * 0), dim=1), dim=1)[:, 0]
    old = torch.log_softmax(logits / temperature, dim=1)
    new = torch.log_softmax(scores / temperature, dim=1)
    kl = (old.exp() * (old - new)).sum(dim=1)

    return pair * weights[:, 0], kl * weights[:, 1], scores


def gradients(params, batch, temperature, density, device, mean_mass=1.):
    tensors = [torch.from_numpy(p).to(device).requires_grad_() for p in params]
    pair, kl, _ = losses(tensors, batch, temperature)
    # Normalize by whole-training-set label density rather than over-weighting
    # a batch that happens to contain only one decisive game.
    loss = pair.mean() / density + KL_WEIGHT * kl.mean() / mean_mass
    loss.backward()
    grads = [p.grad.detach().cpu().numpy() for p in tensors]
    norm = np.sqrt(sum(np.square(g).sum() for g in grads))
    if not np.isfinite(norm):
        raise ValueError("Nonfinite gradient")

    return [g * CLIP_NORM / norm for g in grads] if norm > CLIP_NORM else grads


@torch.no_grad()
def evaluate(params, data, scaling, raw, temperature, device, exported=None):
    tensors = [torch.from_numpy(p).to(device) for p in params]
    wins = base = switches = informative = total = pair_loss = kl_sum = error = 0.
    for start in range(0, len(data), BATCH):
        rows = data[start:start+BATCH]
        packed = pack(rows, scaling, raw, device)
        pair, kl, scores = losses(tensors, packed, temperature)
        pair_loss += float(pair.cpu().numpy().sum())
        kl_sum += float(kl.cpu().numpy().sum())
        scores = scores.cpu().numpy()
        for row, output in zip(rows, scores, strict=True):
            n = len(row.logits)
            scores_i = output[:n]
            if not np.isfinite(scores_i).all():
                raise ValueError("Nonfinite corrected score")
            if exported:
                restored = exported(row.logits[None], row.actions[None], row.shared[None])[0]
                gap = np.max(np.abs(restored - scores_i))
                if not gap < TOLERANCE:
                    raise ValueError(f"Export differs from training: {gap}")
                error = max(error, float(gap))
            switches += int(np.argmax(scores_i) != np.argmax(row.logits))
            if row.weight:
                informative += 1
                total += row.weight * row.mass
                wins += float(row.direction @ scores_i > 0)
                base += float(row.direction @ row.logits > 0)
    if not total:
        raise ValueError("Need informative comparisons in each partition")

    return dict(rows=len(data), informative=int(informative), labelWeight=total, preferred=int(wins),
                baselinePreferred=int(base), switches=int(switches), loss=pair_loss/total,
                kl=kl_sum/sum(row.mass for row in data), exportError=error)


def fit(examples, metadata, digest, output, device, adapter):
    train = [r for r in examples if r.split == TRAIN]
    valid = [r for r in examples if r.split == VALIDATION]
    if not all(any(r.weight for r in rows) for rows in (train, valid)):
        raise ValueError("Need decisive comparisons in both training and validation")
    density = float(np.mean([r.weight * r.mass for r in train]))
    mean_mass = float(np.mean([r.mass for r in train]))
    raw, temp = metadata["rawWidth"], metadata["temperature"]
    rng = np.random.default_rng(SEED)
    scaling = head.scalers(train, raw)
    params = head.initialize(scaling, raw, rng)
    optimizer = Adam(params, RATE, weight_decay=DECAY)
    history = [evaluate(params, valid, scaling, raw, temp, device)]
    best, epoch, minimum = None, 0, np.inf
    for current in range(1, EPOCHS+1):
        order = rng.permutation(len(train))
        for start in range(0, len(train), BATCH):
            batch = [train[i] for i in order[start:start+BATCH]]
            packed = pack(batch, scaling, raw, device)
            optimizer.update(params, gradients(params, packed, temp, density, device, mean_mass))
        stats = evaluate(params, valid, scaling, raw, temp, device)
        history.append(stats)
        print(current, stats, flush=True)
        metric = stats["loss"] + KL_WEIGHT * stats["kl"]
        if metric < minimum:
            minimum, epoch, best = metric, current, [p.copy() for p in params]
        if current - epoch >= PATIENCE:
            break
    if best is None:
        raise ValueError("No finite validation loss")
    output.mkdir(parents=True)
    path = output / MODEL
    head.export(path, best, scaling, raw, metadata["policy"])
    predict, _ = head.predictor(path, metadata["policy"])
    settings = dict(rank=head.RANK, rate=RATE, weightDecay=DECAY, epochs=EPOCHS, patience=PATIENCE,
                    batch=BATCH, seed=SEED, klWeight=KL_WEIGHT, temperature=temp, clip=head.CLIP, minStd=head.MIN_STD)
    report = dict(adapter=adapter, source=digest, schedule=metadata["schedule"], policy=metadata["policy"], settings=settings,
                  parameters=sum(p.size for p in params), history=history, bestEpoch=epoch,
                  improved=minimum < history[0]["loss"], model=checksum(path))
    for key in ("pairLabels", "origin", "selection", "multiple", "turnShares"):
        if key in metadata:
            report[key] = metadata[key]
    for key, rows in [(TRAIN, train), (VALIDATION, valid)]:
        report[key] = evaluate(best, rows, scaling, raw, temp, device, predict)
    (output / REPORT).write_text(json.dumps(report, allow_nan=False, indent=2), encoding="utf8")

    return report
