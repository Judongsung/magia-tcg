"""Train one frozen-policy correction from a complete counterfactual run."""
import argparse
from pathlib import Path

from parity import gpu
from preference.examples import load
from preference.filters import arguments
from preference.fit import fit


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("collection", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--two-pair-repeats", type=Path, help="Use the first two repeat rounds for training labels")
    arguments(parser)
    args = parser.parse_args()
    if args.output.exists():
        parser.error("Use a new output directory")
    dataset = load(args.collection, args.two_pair_repeats, kinds=args.kind, tags=args.tag)
    if "selection" in dataset[1]:
        print("Training selection", dataset[1]["selection"], flush=True)
    if "origin" in dataset[1]:
        print("Indistinguishable pairs", dataset[1]["origin"]["collisions"], flush=True)
    if args.two_pair_repeats:
        print("Repeat labels", dataset[1]["pairLabels"], flush=True)
    device, adapter = gpu.open_device()
    print(adapter, flush=True)
    result = fit(*dataset, args.output, device, adapter)
    print("Selected epoch", result["bestEpoch"], "validation improved", result["improved"])


if __name__ == "__main__":
    main()
