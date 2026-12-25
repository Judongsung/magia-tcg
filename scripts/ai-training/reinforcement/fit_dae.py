"""Train a new E13-shaped head from complete frozen-policy games."""
import argparse
from pathlib import Path
from time import monotonic

from parity import gpu
from dae.dataset import archive, write_dataset
from dae.fit import BATCH, EPOCHS, fit
from value import SEED


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("cache", type=Path)
    parser.add_argument("data", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--pilot", action="store_true")
    parser.add_argument("--batch", type=int, default=BATCH)
    parser.add_argument("--epochs", type=int, default=EPOCHS)
    parser.add_argument("--selection", type=Path, help="Training fixture selection from ai:catalog export")
    parser.add_argument("--catalog", type=Path, help="SQLite catalog with the reference and current datasets linked")
    parser.add_argument("--reference", type=Path, help="Reference encoded archive for the common selection metric")
    parser.add_argument("--residual", action="store_true", help="Remove cross-fitted starting advantages in training")
    parser.add_argument("--seed", type=int, default=SEED)
    args = parser.parse_args()
    if args.output.exists():
        parser.error("Use a new model directory")
    cache = archive(args.cache, args.pilot)
    reference = archive(args.reference).digest if args.reference else None
    if not args.data.exists():
        start = monotonic()
        write_dataset(cache, args.data)
        print("Prepared inputs in", monotonic()-start, "seconds", flush=True)
    device, adapter = gpu.open_device()
    report = fit(cache, args.data, args.output, device, adapter, args.batch, args.epochs, args.selection,
                 seed=args.seed, catalog=args.catalog, reference=reference, residual=args.residual)
    print(adapter, "selected epoch", report["bestEpoch"], "validation improved", report["improved"])


if __name__ == "__main__":
    main()
