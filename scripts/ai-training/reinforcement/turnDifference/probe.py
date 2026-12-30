"""Diagnostics only. No target, future feature or probe prediction enters action selection."""
from collections import Counter
from itertools import combinations

import numpy as np
import torch

from .data import scaling, signed_log
from .loss import damping, normalized_targets, per_field, prior_logits

RIDGE = .001
INTERVAL_SEED = 62031
BOOTSTRAPS = 20000
CHUNK = 256
SKIP_FIRST = {"attack-hero", "attack-unit", "end-turn"}


def regress(train_x, target, observed, test_x):
    w = np.zeros((train_x.shape[1], target.shape[1]))
    for j, mask in enumerate(observed.T):
        if mask.any():
            x = train_x[mask]
            system = x.T @ x + len(x) * RIDGE * np.eye(x.shape[1])
            w[:, j] = np.linalg.solve(system, x.T @ target[mask, j])

    return test_x @ w


def baseline(rows, kinds):
    # A shared state would cancel in a purely linear difference. Interact it with type.
    x = np.zeros((len(rows), len(kinds), 4))
    for i, row in enumerate(rows):
        for sign, branch in zip((-1, 1), row["branches"], strict=True):
            move = branch["first"]
            j = kinds.index(move["kind"])
            x[i, j] += sign * np.log1p([1, move["cost"], row["mana"], row["ready"]])

    return x.reshape((len(rows), -1))


def design(data, hidden, epsilon):
    x = hidden[data.pair]
    x = x / np.sqrt((x*x).sum(-1, keepdims=True) + epsilon**2)

    return x[:, 1] - x[:, 0]


def errors(predicted, target):
    distance = np.abs(predicted - target)
    return np.where(distance < 1, .5*distance**2, distance - .5)


def average(values):
    return float(values.mean()) if values.size else None


def groups(data, observed):
    use = observed.any(1)
    quiet = np.array([not any(b["first"]["kind"] in SKIP_FIRST for b in r["branches"]) for r in data.rows])

    return dict(all=use, quiet=use & quiet)


def metrics(predictions, target, observed, data, bootstrap=False):
    result = {}
    for group, use in groups(data, observed).items():
        mask = observed & use[:, None]
        active = mask & (target != 0)
        silent = mask & ~active
        report = dict(positions=int(use.sum()), signals=int(active.sum()))
        samples = {}
        for name, predicted in predictions.items():
            error = errors(predicted, target)
            scores = (error * mask).sum(1)[use] / mask.sum(1)[use]
            samples[name] = scores
            count = mask.sum(0)
            field_mean = (error * mask).sum(0) / np.maximum(count, 1)
            report[name] = dict(mean=average(scores), fieldMean=average(field_mean[count > 0]),
                                nonzero=average(error[active]), zero=average(error[silent]),
                                direction=average((predicted[active] * target[active]) > 0))
        if bootstrap and use.any():
            # There is exactly one pair per retained seed.
            rng = np.random.default_rng(INTERVAL_SEED)
            for x, y in combinations(samples, 2):
                difference = samples[x] - samples[y]
                draws = [rng.choice(difference, size=(min(CHUNK, BOOTSTRAPS-i), len(difference))).mean(1)
                         for i in range(0, BOOTSTRAPS, CHUNK)]
                report[x + "-" + y] = np.quantile(np.concatenate(draws), [.025, .975]).tolist()
        result[group] = report

    return result


def immediate_report(data, target, observed, scales):
    """How much of the difference is already visible right after the first action?"""
    direct = np.full_like(data.delta, np.nan)
    for i, row in enumerate(data.rows):
        original, alternative = [branch.get("direct") for branch in row["branches"]]
        if original is not None and alternative is not None:
            direct[i] = np.asarray(alternative, dtype=float) - np.asarray(original, dtype=float)

    use = observed & np.isfinite(direct)
    later = use & (direct != data.delta)
    prediction = signed_log(direct) / scales

    return dict(observed=int(use.sum()), changedLater=int(later.sum()), rows=int(use.any(1).sum()),
                delayedOnly=int((later & (direct == 0)).sum()),
                error=average(errors(prediction[use], target[use])),
                zero=average(errors(np.zeros_like(target[use]), target[use])))


def cross_validate(data, hidden):
    batch = np.array([r["batch"] for r in data.rows])
    folds = np.unique(batch)
    if len(folds) != 10:
        raise ValueError("Expected ten archived batches")
    kinds = sorted({b["first"]["kind"] for row in data.rows for b in row["branches"]})
    easy = baseline(data.rows, kinds)
    target = np.zeros_like(data.delta)
    scales = np.zeros_like(data.delta)
    mask = np.zeros_like(data.mask)
    predictions = {key: np.zeros_like(target) for key in ["frozen", "simple", "zero"]}
    candidate_batch = np.full(len(hidden), -1)
    for i, row in enumerate(data.rows):
        start = data.pair[i, 0] - row["pair"][0]
        candidate_batch[start:start + row["count"]] = i
    for fold in folds:
        train = batch != fold
        test = ~train
        scale, active = scaling(data.delta[train], data.mask[train])
        scales[test] = scale
        y = signed_log(data.delta) / scale
        valid = data.mask & active
        # Use all candidates in eligible training rows. Exclude this fold before fitting the norm.
        eligible = (candidate_batch >= 0) & train[candidate_batch]
        x = design(data, hidden, damping(hidden[eligible]))
        target[test], mask[test] = y[test], valid[test]
        for name, matrix in [("frozen", x), ("simple", easy)]:
            predictions[name][test] = regress(matrix[train], y[train], valid[train], matrix[test])

    report = metrics(predictions, target, mask, data, bootstrap=True)
    report["immediate"] = immediate_report(data, target, mask, scales)

    return report


def classification(data, choice):
    actual = torch.from_numpy(data.end).flatten()
    loss = torch.nn.functional.cross_entropy(choice, actual, reduction="none")
    best = choice.argmax(1)
    outcomes = {}
    for i, label in enumerate(data.classes):
        ix = actual == i
        outcomes[label] = dict(count=int(ix.sum()), selected=int((best == i).sum()),
            recall=average((best[ix] == i).numpy()), logLoss=average(loss[ix].numpy()),
            predictions=dict(Counter(data.classes[k] for k in best[ix].tolist())))

    return dict(endLoss=float(loss.mean()), outcomes=outcomes)


@torch.no_grad()
def evaluate(data, hidden, model, scale, active, references, training):
    diff, logits = model(hidden[torch.from_numpy(data.pair)])
    target, mask = normalized_targets(data, scale, active)
    value = torch.nn.functional.smooth_l1_loss(diff, target, reduction="none")
    predictions = dict(joint=diff.numpy(), zero=np.zeros_like(data.delta), **references)
    report = metrics(predictions, target.numpy(), mask.numpy(), data, bootstrap=True)
    report["immediate"] = immediate_report(data, target.numpy(), mask.numpy(), scale)
    report["fields"] = {k: float(x) if ok else None for k, x, ok in zip(
        data.fields, per_field(value, mask), mask.any(0), strict=True)}
    choice = logits.flatten(0, 1)
    report.update(classification(data, choice))
    report["trainPrior"] = classification(data, prior_logits(training).expand_as(choice))

    return report
