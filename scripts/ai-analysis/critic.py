"""Score reference-policy context and zone vectors with the original frozen critic."""
import json
from pathlib import Path
import sys

import numpy as np

TRAINING = Path(__file__).resolve().parents[1] / "ai-training"
sys.path[:0] = [str(TRAINING / "reinforcement"), str(TRAINING)]
from network import sigmoid
from strategies.gae import CriticAdvantages, GAE_LAMBDA


def score(directory, actor, count, source):
    report = json.loads((directory / "report.json").read_bytes())
    manifest = dict(policy=actor, temperature=report["temperature"])
    critic = CriticAdvantages(manifest, directory, GAE_LAMBDA)
    inputs = np.frombuffer(source, dtype="<f4").reshape(count, critic.mean.size)
    if not np.isfinite(inputs).all():
        raise ValueError("Invalid critic inputs")

    return sigmoid(critic.predict(inputs)).tolist()


if __name__ == "__main__":
    folder, policy, size = sys.argv[1:]
    print(json.dumps(score(Path(folder), policy, int(size), sys.stdin.buffer.read()), allow_nan=False))
