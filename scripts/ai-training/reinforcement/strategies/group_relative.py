"""Leave-one-out baseline over independent plays of the same deal, before PPO clipping."""

import numpy as np

from value_data import targets

SIDES = 2
DRAW = 0


class GroupAdvantages:
    def __init__(self, manifest, critic, gae_lambda):
        if critic is not None or gae_lambda is not None:
            raise ValueError("Group-relative training does not use a critic or GAE")
        self.repeats = manifest.get("groupSize")
        if type(self.repeats) is not int or self.repeats < 2:
            raise ValueError("Each starting side requires multiple samples")
        self.games = []

    def predict(self, features):
        return ()

    def add(self, opponent, rows, winner, predictions):
        targets(rows, winner)  # Validate terminal rewards, including out-of-turn decisions.
        result = DRAW if winner is None else (1 if winner == 0 else -1)
        signs = np.array([1 if row["owner"] == 0 else -1 for row in rows], np.float32)
        self.games.append((result, signs))

    def finish(self):
        if not self.games or len(self.games) % (SIDES * self.repeats):
            raise ValueError("Incomplete group of deals")
        # Fixtures are ordered by matchup, then replica, then starting side.
        returns = np.array([r for r, _ in self.games], np.float32).reshape(-1, self.repeats, SIDES)
        baseline = (returns.sum(axis=1, keepdims=True) - returns) / (self.repeats - 1)
        relative = (returns - baseline).ravel()
        # Keep draws and unanimous groups at their actual relative value. Centering
        # across all decisions would give unanimous games a spurious gradient.
        delta = np.concatenate([score * signs for score, (_, signs) in zip(relative, self.games, strict=True)])
        if not np.any(delta):
            raise ValueError("No differing group outcomes with trainable decisions")
        tied = np.ptp(returns, axis=1) == 0
        evidence = dict(critic=None, groups=tied.size, unanimousGroups=int(tied.sum()),
                        signalDecisions=int(np.count_nonzero(delta)), meanAdvantage=float(delta.mean()),
                        stdAdvantage=float(delta.std()))

        return delta, evidence
