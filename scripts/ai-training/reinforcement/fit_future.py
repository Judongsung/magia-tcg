"""Predict the opponent reply and next own turn from actual E12 self-play decisions."""
import argparse
from math import isfinite
from pathlib import Path

from parity import gpu
from future.loss import Weights
from future.train import BATCH, MICRO_BATCH, PROBE_RATE, RATE, run


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("data", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--probe-epochs", type=int, default=1)
    parser.add_argument("--epochs", type=int, default=0, help="Additional policy fine-tuning epochs")
    parser.add_argument("--batch", type=int, default=BATCH)
    parser.add_argument("--micro-batch", type=int, default=MICRO_BATCH)
    parser.add_argument("--probe-rate", type=float, default=PROBE_RATE)
    parser.add_argument("--rate", type=float, default=RATE)
    for name, value in vars(Weights()).items():
        parser.add_argument(f"--{name}-weight", type=float, default=value)
    args = parser.parse_args()
    weights = Weights(**{k: getattr(args, k + "_weight") for k in vars(Weights())})
    if args.output.exists():
        parser.error("Use a fresh output directory")
    if args.epochs < 0 or min(args.probe_epochs, args.batch, args.micro_batch) < 1:
        parser.error("Expected a positive probe count and batch sizes, nonnegative policy epochs")
    if not all(isfinite(x) and x > 0 for x in (args.probe_rate, args.rate)):
        parser.error("Expected positive learning rates")
    if not all(isfinite(x) and x >= 0 for x in vars(weights).values()) or not any(vars(weights).values()):
        parser.error("Expected finite nonnegative weights with at least one enabled objective")
    run(args, weights, *gpu.open_device())


if __name__ == "__main__":
    main()
