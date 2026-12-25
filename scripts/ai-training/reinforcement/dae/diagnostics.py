"""Check a frozen exported correction on held-out games, before any new matches."""
from collections import Counter, defaultdict
from dataclasses import replace

import numpy as np

from parity import TOLERANCE
from preference.examples import TURN_BANDS, turn_band
from preference.head import predictor
from .dataset import probabilities

FIRST, SECOND = "first", "second"
REACTION = "otherTurn"


def behavior(scores, corrected, temperature, kinds):
    top, new = int(scores.argmax()), int(corrected.argmax())
    p = (scores - scores.max()) / temperature
    q = (corrected - corrected.max()) / temperature
    p -= np.log(np.exp(p).sum())
    q -= np.log(np.exp(q).sum())

    return dict(decisions=1, changed=int(new != top), typeChanges=int(kinds[top] != kinds[new]),
                kl=float(np.exp(p) @ (p - q)))


def diagnose(cache, path, validation_seeds=None, observe_game=None):
    policy, temperature = cache.source["policy"], cache.source["temperature"]
    predict, _ = predictor(path, policy, runtime=True)
    by_band = defaultdict(Counter)
    totals = Counter()
    losses = []
    if validation_seeds is not None:
        cache = replace(cache, markers=[m for m in cache.markers if validation_seeds.intersection(m["seeds"])])
    for b in cache.blocks():
        starts, prob = probabilities(b["scores"], b["lengths"], temperature)
        offset = 0
        for i, size in enumerate(b["sizes"]):
            end = offset + size
            if b["train"][i] or (validation_seeds is not None and b["seeds"][i] not in validation_seeds):
                offset = end
                continue
            sums = np.zeros(2)
            for j in range(offset, end):
                owner = b["owner"][j]
                seat = FIRST if owner == b["first"][i] else SECOND
                phase = REACTION if b["outOfTurn"][j] else TURN_BANDS[turn_band(int(b["turn"][j]))]
                span = slice(starts[j], starts[j] + b["lengths"][j])
                original = b["scores"][span]
                scores = predict(original[None], b["arms"][span][None], b["shared"][j:j+1])[0]
                delta = scores - original
                sums[owner] += delta[b["selected"][j]] - prob[span] @ delta
                info = behavior(original, scores, temperature, b["codes"][span])
                totals.update(info)
                by_band[seat, phase].update(info)
            outcome = b["winners"][i]
            rewards = np.zeros(2) if outcome < 0 else np.where(np.arange(2) == outcome, 1., -1.)
            losses.append(float(np.square(rewards - sums).mean()))
            if observe_game is not None:
                observe_game(int(b["seeds"][i]), int(b["first"][i]), sums, rewards)
            offset = end
    if validation_seeds is not None and len(losses) != 2 * len(validation_seeds):
        raise ValueError("Missing paired validation games")
    if not losses or not np.isfinite(losses).all():
        raise ValueError("No finite held-out trajectory losses")
    for stats in (totals, *by_band.values()):
        stats["kl"] /= stats["decisions"]
    pairs = np.asarray(losses).reshape(-1, 2).mean(axis=1)
    bands = {side: {band: value for (s, band), value in by_band.items() if s == side} for side in (FIRST, SECOND)}

    return dict(total=totals, bands=bands, games=len(losses), loss=float(pairs.mean()))


def verify_export(cache, model, reference_loss, validation_seeds=None):
    stats = diagnose(cache, model, validation_seeds)
    error = abs(stats["loss"] - reference_loss)
    if not error < TOLERANCE:
        raise ValueError(f"Exported game loss differs from selected checkpoint: {error}")

    return dict(stats, lossError=error)
