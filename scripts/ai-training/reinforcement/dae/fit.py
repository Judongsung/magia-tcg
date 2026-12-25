"""Direct advantage estimation on the two decision sequences of each complete game."""
from time import monotonic

import numpy as np
import torch

from network import Adam
from optimizer import checksum
from parity import TOLERANCE
from preference import head
from preference.fit import MODEL, REPORT, RATE, DECAY
from value import CLIP_NORM, SEED
from .dataset import load_dataset, training_indices
from .diagnostics import verify_export
from .encode import save_json
from .opening import build_study, score, FOLDS

EPOCHS = 5
BATCH = 32
SEATS = 2
DRAW = -1


def pack(features, index, games, scaling, raw, baseline=None):
    sizes = index["sizes"][games]
    starts = index["starts"][games]
    winners = index["winners"][games]
    seats = np.arange(SEATS)
    if (np.any(sizes <= 0) or np.any(winners < DRAW) or np.any(winners >= SEATS)):
        raise ValueError("Invalid DAE game result or empty trajectory")
    labels = np.where(winners[:, None] == DRAW, 0., np.where(winners[:, None] == seats, 1., -1.))
    if baseline is not None:
        labels -= baseline[games]
    times = np.arange(sizes.max())
    active = times < sizes[:, None]
    offsets = starts[:, None] + times
    rows = np.zeros((*active.shape, features.shape[1]), np.float32)
    rows[active] = features[offsets[active]]
    owners = np.full(active.shape, DRAW, np.int32)
    owners[active] = index["owner"][offsets[active]]
    masks = (owners[:, None, :] == seats[:, None]).astype(np.float32)
    if not np.array_equal(masks.sum(1), active):
        raise ValueError("Every decision must have exactly one credit recipient")
    n = len(scaling[0][0])
    action_factor, state_factor = head.factors(scaling, raw)

    return (rows[:, :, :n] * action_factor, rows[:, :, n:] * state_factor,
            masks, labels.astype(np.float32))


def credit(params, batch):
    actions, states, masks, _ = batch
    # Each decision has its own state and a single centered action. Never
    # divide by sequence length: a win corresponds to the SUM of contributions.
    size, steps, width = actions.shape
    advantages = head.forward(params, actions.reshape(-1, 1, width), states.reshape(size * steps, -1))

    return (masks * advantages.reshape(size, 1, steps)).sum(dim=-1)


def loss(params, batch):
    residual = credit(params, batch) - batch[-1]

    return (residual * residual).mean()


def upload(arrays, device):
    return [torch.from_numpy(np.ascontiguousarray(a)).to(device) for a in arrays]


def gradient(params, batch):
    tensors = [p.detach().requires_grad_() for p in params]
    objective = loss(tensors, batch)
    objective.backward()
    grads = [p.grad.detach().cpu().numpy() for p in tensors]
    norm = np.sqrt(sum(np.square(g).sum() for g in grads))
    if not np.isfinite(norm):
        raise ValueError("Nonfinite DAE gradient")

    return [g * CLIP_NORM / norm for g in grads] if norm > CLIP_NORM else grads


def verify_device(params, arrays, device):
    cpu, gpu = upload(params, "cpu"), upload(params, device)
    a, b = upload(arrays, "cpu"), upload(arrays, device)
    errors = [float((credit(cpu, a) - credit(gpu, b).cpu()).abs().max())]
    for x, y in zip(gradient(cpu, a), gradient(gpu, b), strict=True):
        errors.append(float(np.abs(x - y).max()))
    if not np.all(np.array(errors) < TOLERANCE):
        raise ValueError(f"DAE CPU/device parity failed: {errors}")

    return max(errors)


@torch.no_grad()
def evaluate(params, pack_games, games, first, device, batch_size, study=None):
    tensors = upload(params, device)
    estimates, outcomes = [], []
    for start in range(0, len(games), batch_size):
        batch = upload(pack_games(games[start:start+batch_size]), device)
        estimates.append(credit(tensors, batch).cpu().numpy())
        outcomes.append(batch[-1].cpu().numpy())
    estimate = np.concatenate(estimates).astype(np.float64)
    result = np.concatenate(outcomes)
    values = np.square(estimate - result)
    if not np.isfinite(values).all():
        raise ValueError("Nonfinite DAE evaluation")
    first = first[games]
    index = np.arange(len(games))

    # Relative to zero correction, MSE changes by energy minus twice the alignment.
    metrics = dict(loss=float(values.mean()), first=float(values[index, first].mean()),
                   second=float(values[index, 1-first].mean()), alignment=float((estimate*result).mean()),
                   energy=float(np.square(estimate).mean()))
    if study is not None:
        metrics["common"] = score(estimate, result, study.common[games], first)
        metrics["ownBaseline"] = score(estimate, result, study.expected[games], first)

    return metrics


def fit(cache, data, output, device, adapter, batch_size=BATCH, epochs=EPOCHS, selection=None, *,
        seed=SEED, catalog=None, reference=None, residual=False):
    if batch_size <= 0 or epochs <= 0:
        raise ValueError("Batch size and epochs must be positive")
    if ((reference is None) != (catalog is None) or (residual and reference is None)
            or (selection is not None and reference is not None)):
        raise ValueError("Opening study requires a catalog and reference, without a filtered selection")
    features, index, scaling = load_dataset(cache, data)
    study = build_study(catalog, cache.digest, reference, index) if reference is not None else None
    train = training_indices(index, cache.digest, selection)
    valid = np.flatnonzero(study.validation if study else ~index["train"])
    validation_seeds = set(index["seeds"][valid]) if study else None
    raw, policy = cache.source["rawWidth"], cache.source["policy"]
    rng = np.random.default_rng(seed)
    params = head.initialize(scaling, raw, rng)
    optimizer = Adam(params, RATE, weight_decay=DECAY)
    output.mkdir(parents=True)

    def training_batch(indices):
        return pack(features, index, indices, scaling, raw, study.expected if residual else None)

    def validation_batch(indices):
        return pack(features, index, indices, scaling, raw)

    def describe(indices):
        return dict(games=len(indices), decisions=int(index["sizes"][indices].sum()))

    settings = dict(seed=seed, rate=RATE, weightDecay=DECAY, batch=batch_size, epochs=epochs,
                    rank=head.RANK, clipNorm=CLIP_NORM, temperature=cache.source["temperature"])
    if selection is not None:
        settings["selection"] = checksum(selection)
    snapshots = set()
    if study:
        settings.update(reference=reference, residual=residual, folds=FOLDS, foldSeed=SEED,
                        confirmationGames=int(study.confirmation.sum()))
        if study.confirmation.any():
            # Match the smaller run's update budget. Never select a model from these snapshots.
            steps = (int(study.original[train].sum()) + batch_size - 1) // batch_size
            snapshots = {i * steps for i in range(1, epochs+1)}
    updates = 0
    history = []
    best, best_epoch, best_loss = None, 0, np.inf
    for epoch in range(epochs+1):
        start = monotonic()
        if epoch:
            order = rng.permutation(train)
            for offset in range(0, len(order), batch_size):
                batch = upload(training_batch(order[offset:offset+batch_size]), device)
                optimizer.update(params, gradient(upload(params, device), batch))
                updates += 1
                if updates in snapshots:
                    head.export(output / f"step-{updates}.json", params, scaling, raw, policy)
        parity = verify_device(params, training_batch(train[:batch_size]), device)
        training = evaluate(params, training_batch, train, index["first"], device, batch_size)
        validation = evaluate(params, validation_batch, valid, index["first"], device, batch_size, study)
        path = output / f"epoch-{epoch}.json"
        head.export(path, params, scaling, raw, policy)
        stats = dict(epoch=epoch, updates=updates, train=training, validation=validation, parity=parity, model=checksum(path),
                     elapsed=monotonic()-start)
        history.append(stats)
        save_json(output / "history.json", history)
        print(epoch, stats, flush=True)
        metric = validation["common"]["delta"] if study else validation["loss"]
        if metric < best_loss:
            best, best_epoch, best_loss = path, epoch, metric
    model = output / MODEL
    model.write_bytes(best.read_bytes())
    audit = verify_export(cache, model, history[best_epoch]["validation"]["loss"], validation_seeds)
    report = dict(settings=settings, adapter=adapter, source=cache.digest, policy=policy,
                  catalog=cache.source["catalog"], history=history, bestEpoch=best_epoch, improved=best_epoch != 0,
                  train=describe(train), validation=describe(valid), parameters=sum(p.size for p in params),
                  model=checksum(model), audit=audit)
    save_json(output / REPORT, report)

    return report
