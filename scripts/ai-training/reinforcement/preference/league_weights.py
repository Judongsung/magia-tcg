"""Training-only league weights. Points always mean alternative minus original."""
from dataclasses import dataclass
from enum import Enum

POINTS = (-1, -.5, 0, .5, 1)


class Rule(str, Enum):
    BASELINE = "A"
    DROP_WEAK_REVERSAL = "B"


@dataclass(frozen=True)
class Preference:
    direction: int
    weight: float


def sign(x):
    return int(x > 0) - int(x < 0)


def preference(initial, repeats, rule, *, aligned=None):
    """Retain the original direction for audit even if B masks the ranking loss."""
    rule = Rule(rule)
    if initial not in POINTS or len(repeats) != (2 if initial else 0):
        raise ValueError("Expected two repeats only on a non-tied initial pair")
    if any(x not in POINTS for x in repeats):
        raise ValueError("Invalid score difference")
    if aligned is not None and list(aligned) != [sign(initial) * x for x in repeats]:
        raise ValueError("Original and initial-winner coordinates disagree")

    vote = sum(sign(x) for x in repeats)
    weak_reversal = abs(vote) == 1 and vote * initial < 0
    excluded = rule == Rule.DROP_WEAK_REVERSAL and weak_reversal

    return Preference(sign(vote), 0. if excluded else abs(vote) / 2)


def weights(labels, rule):
    """Return ranking targets and the common A density. Call once on the entire split."""
    pairs = [(row["initial"], row["repeats"], row.get("aligned")) for row in labels]
    reference = [preference(x, y, Rule.BASELINE, aligned=z) for x, y, z in pairs]
    mass = sum(row.weight for row in reference)
    if not mass:
        raise ValueError("No informative comparison in the full training split")

    return [preference(x, y, rule, aligned=z) for x, y, z in pairs], mass / len(pairs)
