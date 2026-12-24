"""One-decision offline estimates. These are not full-game policy win rates."""
import numpy as np

from pairs.data import OTHER

RESAMPLES = 10000
CONFIDENCE = (.025, .975)
BOOTSTRAP_SEED = 62032
SWITCH_THRESHOLD = .05


def conditional_second(probabilities):
    mass = probabilities.sum(axis=1)
    if not (np.isfinite(probabilities).all() and (probabilities > 0).all() and (mass <= 1 + 1e-8).all()):
        raise ValueError("Invalid logging probabilities")

    return probabilities[:, 1] / mass


def residual_error(outcome, baseline, choice, probability, delta):
    if not np.isin(choice, [0, 1]).all():
        raise ValueError("Only observed top-two choices can contribute to the residual loss")

    return outcome - baseline - (choice - probability) * delta


def contrasts(outcome, baseline, choice, probabilities, delta):
    """AIPW on *all* eligible states, including those where neither arm was played."""
    p = conditional_second(probabilities)
    first = np.clip(baseline - p * delta, 0, 1)
    second = np.clip(baseline + (1 - p) * delta, 0, 1)
    # Other actions supply no observed outcome for either arm.
    a = first + (choice == 0) * (outcome - first) / probabilities[:, 0]
    b = second + (choice == 1) * (outcome - second) / probabilities[:, 1]

    return b - a


def estimate(values, seeds):
    if not len(values):
        return None
    if not np.isfinite(values).all():
        raise ValueError("Nonfinite evaluation metric")
    _, clusters = np.unique(seeds, return_inverse=True)
    total = np.bincount(clusters, weights=values)
    counts = np.bincount(clusters)
    rng = np.random.default_rng(BOOTSTRAP_SEED)
    ids = rng.integers(len(total), size=(RESAMPLES, len(total)))
    draws = total[ids].sum(axis=1) / counts[ids].sum(axis=1)
    interval = np.quantile(draws, CONFIDENCE).tolist() if len(total) > 1 else None

    return dict(mean=float(values.mean()), interval=interval, fixtures=len(total), decisions=len(values))


def evaluate(outcome, baseline, choice, probabilities, delta, seeds):
    pair = choice != OTHER
    p = conditional_second(probabilities)
    null = outcome[pair] - baseline[pair]
    error = residual_error(outcome[pair], baseline[pair], choice[pair], p[pair], delta[pair])
    effect = contrasts(outcome, baseline, choice, probabilities, delta)
    switch = delta > SWITCH_THRESHOLD
    # Independent check using only logged outcomes, without either prediction.
    ips = outcome * ((choice == 1) / probabilities[:, 1] - (choice == 0) / probabilities[:, 0])

    return dict(eligible=len(choice), selected=int(pair.sum()), second=int((choice == 1).sum()),
                meanLoggedSecond=float(p[pair].mean()), observedSecond=float(choice[pair].mean()),
                nullLoss=float(np.mean(null ** 2)), loss=float(np.mean(error ** 2)),
                lossChange=estimate(error ** 2 - null ** 2, seeds[pair]),
                switches=int(switch.sum()), switchRate=float(switch.mean()),
                predictedGain=float((switch * delta).mean()),
                gain=estimate(switch * effect, seeds), ipsGain=estimate(switch * ips, seeds),
                atSwitch=estimate(effect[switch], seeds[switch]), alwaysSecond=estimate(effect, seeds))
