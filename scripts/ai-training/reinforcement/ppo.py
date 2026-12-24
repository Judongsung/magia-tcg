"""Train on an existing PPO collection using its value checkpoint."""

import argparse
from pathlib import Path

from strategies.gae import GAE_LAMBDA
from training.trainer import run, DEFAULT_EPOCHS


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("folder", type=Path)
    parser.add_argument("critic", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--epochs", type=int, default=DEFAULT_EPOCHS)
    parser.add_argument("--previous", type=Path)
    parser.add_argument("--refit", action="store_true", help="Accept a verified critic refit at this checkpoint only")
    parser.add_argument("--gae-lambda", type=float, default=GAE_LAMBDA, help="GAE trace decay in [0, 1]")
    parser.add_argument("--learning-rate", type=float, help="Explicitly set the rate, preserving any restored Adam moments")
    parser.add_argument("--reference-weight", type=float, help="Weight of the KL penalty against the initial policy")
    run(**vars(parser.parse_args()))
