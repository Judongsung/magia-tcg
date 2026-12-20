"""Undiscounted terminal reward, one timeline per acting seat."""

import numpy as np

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
