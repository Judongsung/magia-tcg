"""Estimate advantages from a frozen critic on each acting seat's timeline."""

import json

import numpy as np

from critic_checkpoint import load_critic
from value_data import targets

GAE_LAMBDA = 0.95


def advantages(rows, winner, values, trace=GAE_LAMBDA):
    returns, _ = targets(rows, winner)
    if len(values) != len(rows) or not np.isfinite(values).all() or not 0 <= trace <= 1:
        raise ValueError("Invalid critic predictions or GAE coefficient")
    future = {}
    result = np.empty(len(values), np.float32)
    for i in reversed(range(len(rows))):
        row = rows[i]
        owner = row["owner"]
        next_value, next_advantage = future.get(owner, (0., 0.))
        result[i] = row["reward"] + next_value - values[i] + trace * next_advantage
        future[owner] = values[i], result[i]

    if trace == 1:
        np.testing.assert_allclose(result, returns - values, atol=1e-5)

    return result


def diagnostics(games, advantages_by_decision=None):
    from value import metrics

    result = {}
    for key in ["all", *sorted({g[0] for g in games})]:
        group = [g for g in games if key == "all" or g[0] == key]
        data = [np.concatenate(column) for column in zip(*(g[1:] for g in group), strict=True)]
        outcomes, weights, logits, entropy, normalized = data
        if not len(outcomes):
            continue
        result[key] = dict(metrics(outcomes, weights, logits), games=len(group),
                           entropy=float(np.average(entropy, weights=weights)),
                           normalizedEntropy=float(np.average(normalized, weights=weights)))
    if advantages_by_decision is not None:
        # Compare centering choices on the same trajectories. PPO still uses the
        # generation-wide normalization, including games with very few decisions.
        kinds = np.repeat([g[0] for g in games], [len(g[1]) for g in games])
        for kind in np.unique(kinds):
            values = advantages_by_decision[kinds == kind]
            if len(values):
                mean = values.mean()
                result[kind]["meanNormalizedAdvantage"] = float(mean)
                result[kind]["signChangesIfCentered"] = int(np.count_nonzero(
                    np.sign(values) != np.sign(values - mean)))

    return result


class CriticAdvantages:
    repeats = 1

    def __init__(self, manifest, critic, gae_lambda):
        from optimizer import checksum

        if critic is None or not 0 <= gae_lambda <= 1:
            raise ValueError("Expected a critic and GAE lambda in [0, 1]")
        report = json.loads((critic / "report.json").read_bytes())
        path = critic / "critic.npz"
        if (report["actor"] != manifest.get("reference", manifest["policy"]) or
                report["critic"] != checksum(path) or not report["passed"] or
                manifest["temperature"] != report["temperature"]):
            raise ValueError("Value checkpoint mismatch")
        self.critic = report["critic"]
        self.trace = gae_lambda
        self.weights, self.mean, self.inverse, self.clip = load_critic(path)
        self.games, self.estimates, self.signals = [], [], []

    def predict(self, features):
        from network import forward

        x = np.clip((features - self.mean) * self.inverse, -self.clip, self.clip)

        return forward(self.weights, x)[1]

    def add(self, opponent, rows, winner, predictions):
        from network import sigmoid

        logits = np.asarray(predictions, np.float64)
        entropy = np.array([r["entropy"] for r in rows])
        normalized = entropy / np.log([len(r["scores"]) for r in rows])
        self.games.append((opponent, *targets(rows, winner), logits, entropy, normalized))
        values = 2 * sigmoid(np.asarray(predictions, np.float32)) - 1
        self.estimates.extend(values)
        self.signals.extend(advantages(rows, winner, values, self.trace))

    def finish(self):
        delta = np.asarray(self.signals, np.float32)
        if not np.isfinite(delta).all() or delta.std() < 1e-8:
            raise ValueError("Invalid advantages")
        normalized = (delta - delta.mean()) / delta.std()
        outcomes = np.concatenate([game[1] for game in self.games])
        terminal_advantage = outcomes - np.asarray(self.estimates)
        disagreement = dict(raw=int(np.count_nonzero(np.sign(delta) != np.sign(terminal_advantage))),
                            normalizedVsOutcome=int(np.count_nonzero(np.sign(normalized) != np.sign(outcomes))))
        evidence = dict(critic=self.critic, signDisagreement=disagreement, diagnostics=diagnostics(self.games, normalized),
                        meanValue=float(np.mean(self.estimates)), meanAdvantage=float(delta.mean()),
                        stdAdvantage=float(delta.std()))

        return normalized, evidence
