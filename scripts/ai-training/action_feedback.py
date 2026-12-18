"""Optional feedback within one scored decision. No changes to legal actions."""

import numpy as np

from refine_policy import compare


def _unlikelihood(scores, rejected):
    """Average -log(1 - p_bad) without subtracting near-unit probabilities."""
    loss = 0.
    gradient = np.zeros_like(scores)
    for bad in rejected:
        others = np.arange(len(scores)) != bad
        remaining = np.logaddexp.reduce(scores[others])
        difference = scores[bad] - remaining
        loss += np.logaddexp(0., difference)
        probability = np.exp(-np.logaddexp(0., -difference))
        gradient[bad] += probability
        gradient[others] -= probability * np.exp(scores[others] - remaining)

    return loss / len(rejected), gradient / len(rejected)


def _preference(scores, preferred, rejected):
    """Rank the preferred action above the alternatives that were actually compared."""
    count = len(rejected)
    pairs = np.column_stack((np.full(count, preferred), rejected)).ravel()
    loss, derivative = compare(scores[pairs], np.ones(count), np.full(count, 1 / count))
    gradient = np.zeros_like(scores)
    np.add.at(gradient, pairs, derivative.ravel())

    return loss, gradient


def feedback_loss(scores, preferred, rejected, *, rank):
    """Return loss and logit gradients before weighting this decision in its batch."""
    scores = np.asarray(scores, dtype=np.float64)
    if scores.ndim != 1 or not np.isfinite(scores).all():
        raise ValueError("Expected finite scores for one decision")
    indices = np.asarray([preferred, *rejected])
    if (len(indices) < 2 or not np.issubdtype(indices.dtype, np.integer)
            or np.any(indices < 0) or np.any(indices >= len(scores)) or len(np.unique(indices)) != len(indices)):
        raise ValueError("Invalid or overlapping action indices")
    if rank:
        return _preference(scores, preferred, indices[1:])

    return _unlikelihood(scores, indices[1:])


def winning_set_loss(scores, winners, failures):
    """Negative log probability of any win, conditional on classified actions."""
    scores = np.asarray(scores, dtype=np.float64)
    if scores.ndim != 1 or not np.isfinite(scores).all():
        raise ValueError("Expected finite scores for one decision")
    classified = np.asarray([*winners, *failures])
    gradient = np.zeros_like(scores)
    if not len(classified):
        return 0., gradient
    if (classified.ndim != 1 or not np.issubdtype(classified.dtype, np.integer)
            or np.any(classified < 0) or np.any(classified >= len(scores))
            or len(np.unique(classified)) != len(classified)):
        raise ValueError("Invalid or overlapping action sets")
    if not len(winners) or not len(failures):
        return 0., gradient

    # The entire decision still contributes to the encoder's context. Unverified
    # actions contribute to neither partition and receive no direct gradient.
    winning = classified[:len(winners)]
    centered = scores - scores[classified].max()
    total = np.logaddexp.reduce(centered[classified])
    positive = np.logaddexp.reduce(centered[winning])
    gradient[classified] = np.exp(centered[classified] - total)
    gradient[winning] -= np.exp(centered[winning] - positive)

    return total - positive, gradient
