"""Offline top-two correction experiment. No new games or policy changes."""
import argparse
import json
from pathlib import Path

from parity import gpu
from pairs.data import dataset


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("folder", type=Path)
    parser.add_argument("cache", type=Path)
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    device, adapter = gpu.open_device()
    print(adapter, flush=True)
    data = dataset(args.folder, args.cache, device, adapter)
    print("Verified", data[-1]["decisions"], "decisions; max errors", data[-1]["errors"], flush=True)
    if args.output is not None:
        from pairs.fit import train
        report = train(*data, args.output, device, adapter)
        print(json.dumps(report["test"], indent=2))


if __name__ == "__main__":
    main()
