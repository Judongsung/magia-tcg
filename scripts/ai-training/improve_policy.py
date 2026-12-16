"""One offline self-play improvement step. Only the policy is used for play."""

import argparse
import json
from pathlib import Path

from train import REPORT, export_model, save_json
from train_policy import BEST, first_maximum, ranges
from network import Adam, SEED, PATIENCE
from pooling import context_export, gradients, predict
from policy_data import read_model, parameters
from samples import TRAIN, VALIDATION, TEST, CLIP
from selfplay_values import SPLITS, read_games, add_values

import numpy as np

BETA = 3.0
REGRET = 1.0
ANCHOR = 0.25
EPOCHS = 20
RATE = 0.00025
BATCH = 64
MAX_LOGIT_ERROR = 0.001
GAIN_STEP = 0.10
MAX_WEIGHT = 4.0
WEIGHTED = "weighted"
MATCHED_EPOCHS = (1, 2)
RELAXED_ANCHOR = 0.05
STRONG_REGRET = 10.0
LOSS_VARIANTS = {
    "a": (ANCHOR, REGRET),
    "b": (RELAXED_ANCHOR, REGRET),
    "c": (ANCHOR, STRONG_REGRET),
    "d": (RELAXED_ANCHOR, STRONG_REGRET),
}
VALUE_TOLERANCE = 1e-6


def gain_weights(rows):
    """Weight a decision once, using only the estimated improvement over the prior move."""
    gains = []
    for row in rows:
        q = np.asarray(row["q"])
        if (len(q) != len(row["indices"]) or row["indices"][0] != np.argmax(row["scores"])
                or not np.all((q >= -1) & (q <= 1))):
            raise ValueError("Expected a valid rollout with the prior move first")
        # Rewards are in [-1, 1]. A difference of 0.2 means ten percentage points.
        gains.append((q.max() - q[0]) / 2)
    gains = np.asarray(gains, dtype=np.float32)
    raw = np.minimum(MAX_WEIGHT, 1 + gains / GAIN_STEP)
    weights = raw / raw.mean()
    stats = dict(step=GAIN_STEP, cap=MAX_WEIGHT, boosted=int((gains > 0).sum()),
                 capped=int((raw == MAX_WEIGHT).sum()), atLeastStep=int((gains >= GAIN_STEP).sum()),
                 meanGain=float(gains.mean()), effectiveDecisions=float(weights.sum() ** 2 / (weights @ weights)))

    return weights, stats


def log_policy(scores, sizes):
    starts = ranges(sizes)
    shifted = scores - np.repeat(np.maximum.reduceat(scores, starts), sizes)
    return shifted - np.repeat(np.log(np.add.reduceat(np.exp(shifted), starts)), sizes)


def improvement_loss(scores, old, sizes, indices, lengths, values, weights=None, *,
                     beta=BETA, anchor=ANCHOR, regret=REGRET):
    """Compare evaluated moves conditionally; anchor the complete decision to its prior."""
    starts = ranges(lengths)
    target = log_policy(old[indices] + beta * values, lengths)
    current = log_policy(scores[indices], lengths)
    probability = np.exp(current)
    gaps = np.repeat(np.maximum.reduceat(values, starts), lengths) - values
    expected = np.add.reduceat(probability * gaps, starts)
    kl = np.add.reduceat(np.exp(target) * (target - current), starts)
    prior = log_policy(old, sizes)
    full = log_policy(scores, sizes)
    drift = np.add.reduceat(np.exp(prior) * (prior - full), ranges(sizes))
    delta = anchor * (np.exp(full) - np.exp(prior))
    delta[indices] += probability - np.exp(target) + regret * probability * (gaps - np.repeat(expected, lengths))
    loss = kl + regret * expected + anchor * drift
    if weights is not None:
        loss *= weights
        delta *= np.repeat(weights, sizes)

    return loss, delta / len(sizes), expected, drift


def batch_input(rows, scaler):
    sizes = np.array([len(row["groups"]) for row in rows])
    starts = ranges(sizes)
    lengths = np.array([len(row["indices"]) for row in rows])
    indices = np.concatenate([start + np.asarray(row["indices"]) for start, row in zip(starts, rows)])
    mean, inverse = scaler
    x = np.concatenate([np.asarray(row["rows"], dtype=np.float32).reshape(size, len(mean))
                        for size, row in zip(sizes, rows)])
    x = np.clip((x - mean) * inverse, -CLIP, CLIP)
    groups = np.concatenate([row["groups"] for row in rows])
    old = np.concatenate([row["scores"] for row in rows]).astype(np.float32)
    values = np.concatenate([row["q"] for row in rows]).astype(np.float32)
    if (not np.isfinite(values).all() or not np.isfinite(old).all() or not np.isfinite(x).all()
            or np.any(indices < np.repeat(starts, lengths)) or np.any(indices >= np.repeat(starts + sizes, lengths))
            or len(old) != len(x)):
        raise ValueError("Malformed decision group")
    return (x, sizes, starts, groups), (old, sizes, indices, lengths, values)


def measure(params, batch, method, objective):
    inputs, labels = batch
    _, scores = predict(params, *inputs, method)
    old, sizes, indices, lengths, values = labels
    loss, _, expected, drift = improvement_loss(scores, *labels, **objective)
    first = first_maximum(inputs[0], scores, sizes, ranges(sizes))
    offsets = ranges(lengths)
    previous = indices[offsets]
    evaluated = np.isin(first, indices)
    changed = first != previous
    top = np.maximum.reduceat(values, offsets)
    spread = top - np.minimum.reduceat(values, offsets)
    high = (top - values[offsets]) / 2 >= GAIN_STEP
    best = indices[np.repeat(top, lengths) - values <= VALUE_TOLERANCE]

    return dict(loss=float(loss.mean()), expectedRegret=float(expected.mean()), drift=float(drift.mean()),
                decisions=len(sizes), changed=int(changed.sum()), outside=int((~evaluated).sum()),
                highGain=int(high.sum()), adopted=int(np.isin(first[high], best).sum()),
                qSpread=float(spread.mean()), maxLogitDiff=float(np.max(np.abs(scores - old))))


def width_rows(rows, width):
    """Keep the complete policy context while restricting only the rollout labels."""
    result = {}
    for split, decisions in rows.items():
        result[split] = []
        for row in decisions:
            if sorted(row["indices"]) != list(range(len(row["groups"]))) or len(row["q"]) != len(row["indices"]):
                raise ValueError("Expected one outcome per policy candidate")
            result[split].append(dict(row, indices=row["indices"][:width], q=row["q"][:width]))
    return result


def train(directory, compare_gain=False, beta=BETA, compare_loss=None, compare_width=None):
    if not np.isfinite(beta) or beta < 0:
        raise ValueError("Expected a finite non-negative beta")

    meta = json.loads((directory / "manifest.json").read_text(encoding="utf-8"))
    model, digest = read_model(meta["path"], meta["hash"])
    method = model["context"]["method"]
    scaler = tuple(np.asarray(model[key], dtype=np.float32) for key in ("mean", "inverseStd"))
    params = parameters(model)
    data = read_games(directory, meta)
    output = compare_loss or compare_width or directory
    if output != directory:
        output.mkdir(parents=True)
    common = {"sourceHash": digest, "rate": RATE, "seed": SEED, "games": meta["games"],
              "value": add_values(output, meta, data)}
    rows = {split: [b for game in data[split] for b in game["branches"]] for split in SPLITS}
    for decisions in rows.values():
        for row in decisions:
            del row["outcomes"]
    del data

    def run(dest, anchor, regret, weights=None, stats=None, decisions=rows):
        objective = dict(beta=beta, anchor=anchor, regret=regret)
        before = {key: measure(params, batch_input(split, scaler), method, objective) for key, split in decisions.items()}
        if any(check["maxLogitDiff"] > MAX_LOGIT_ERROR for check in before.values()):
            raise ValueError("Source policy differs from the action collector")
        report = dict(common, **objective, before=before)
        if weights is not None:
            report["gainWeighting"] = stats
        dest.mkdir(exist_ok=True)
        fit_policy(dest, model, scaler, decisions, report, objective, compare_gain or output != directory, weights)

    if compare_width is not None:
        narrow, wide, maximum = meta["widths"]
        # Hold the per-decision weights fixed so only candidate coverage changes.
        weights, stats = gain_weights(width_rows(rows, narrow)[TRAIN])
        for name, width in (("w" + str(narrow), narrow), ("w" + str(wide), wide), ("wall", maximum)):
            common.update(width=width, weightWidth=narrow)
            run(output / name, ANCHOR, STRONG_REGRET, weights, stats, width_rows(rows, width))
        return

    if compare_loss is not None:
        weights, stats = gain_weights(rows[TRAIN])
        for name, (anchor, regret) in LOSS_VARIANTS.items():
            run(output / name, anchor, regret, weights, stats)
        return

    run(directory, ANCHOR, REGRET)
    if compare_gain:
        run(directory / WEIGHTED, ANCHOR, REGRET, *gain_weights(rows[TRAIN]))


def fit_policy(directory, model, scaler, rows, report, objective, save_matched, weights=None):
    # Every variant restarts from the same checkpoint and uses unweighted validation.
    params = parameters(model)
    method = model["context"]["method"]

    def save_policy(filename, checkpoint):
        dense, context = context_export(checkpoint, method)
        return export_model(directory / filename, model, scaler, dense, None,
                            output_activation="linear", context=context)

    valid = batch_input(rows[VALIDATION], scaler)
    best_loss = report["before"][VALIDATION]["loss"]
    best = [p.copy() for p in params]
    best_epoch = 0
    rng = np.random.default_rng(SEED)
    # Keep the shared first layer identical to the one used by the value head.
    optimizer = Adam(params[2:], RATE)
    report["validation"] = []
    for epoch in range(1, EPOCHS + 1):
        order = rng.permutation(len(rows[TRAIN]))
        for start in range(0, len(order), BATCH):
            batch = order[start:start + BATCH]
            inputs, labels = batch_input([rows[TRAIN][i] for i in batch], scaler)
            cache, scores = predict(params, *inputs, method)
            batch_weights = None if weights is None else weights[batch]
            _, delta, _, _ = improvement_loss(scores, *labels, weights=batch_weights, **objective)
            grads = gradients(params, cache, delta[:, None], method, decay=0)
            optimizer.update(params[2:], grads[2:])
        result = measure(params, valid, method, objective)
        report["validation"].append(result)
        if not np.isfinite(result["loss"]):
            raise ValueError("Non-finite improvement loss")
        if save_matched and epoch in MATCHED_EPOCHS:
            # Compare equal training budgets independently of early stopping.
            filename = f"epoch-{epoch}.json"
            report.setdefault("matchedHashes", {})[filename] = save_policy(filename, params)
        if result["loss"] < best_loss:
            best_loss, best_epoch = result["loss"], epoch
            best = [p.copy() for p in params]
        if epoch - best_epoch >= PATIENCE:
            break

    report["epoch"] = best_epoch
    report["test"] = measure(best, batch_input(rows[TEST], scaler), method, objective)
    report["sha256"] = save_policy(BEST + ".json", best)
    save_json(directory / REPORT, report)
    print(directory, "best epoch", best_epoch, "test", report["test"])


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    parser.add_argument("--beta", type=float, default=BETA, help="Scale of action values in the target distribution")
    comparison = parser.add_mutually_exclusive_group()
    comparison.add_argument("--compare-gain", action="store_true", help="Also fit a gain-weighted policy on the same data")
    comparison.add_argument("--compare-loss", type=Path, metavar="OUTPUT",
                            help="Run the gain-weighted anchor/regret comparison in a new directory")
    comparison.add_argument("--compare-width", type=Path, metavar="OUTPUT",
                            help="Compare nested action sets on a fully expanded run, holding decision weights fixed")
    args = parser.parse_args()
    train(args.directory, args.compare_gain, args.beta, args.compare_loss, args.compare_width)
