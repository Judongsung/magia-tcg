"""Train one frozen-policy correction from a complete counterfactual run."""
import argparse
from pathlib import Path

from parity import gpu
from preference.examples import load, reweight_turns
from preference.filters import arguments
from preference.fit import fit
from preference.multigame import merge


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("collection", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--two-pair-repeats", type=Path, help="Use the first two repeat rounds for training labels")
    parser.add_argument("--additional", type=Path, nargs=3, metavar=("POSITIONS", "LABELS", "CACHE"),
                        help="Add new decisions from the same games, with per-game weighting")
    parser.add_argument("--turn-shares", type=float, nargs=3, metavar=("EARLY", "MIDDLE", "LATE"),
                        help="Ranking weight percentages for own turns 1-4, 5-7 and 8+ (total 100)")
    arguments(parser)
    args = parser.parse_args()
    if args.output.exists():
        parser.error("Use a new output directory")
    if args.additional and (not args.two_pair_repeats or args.kind or args.tag):
        parser.error("--additional requires the unfiltered two-pair baseline")
    dataset = load(args.collection, args.two_pair_repeats, kinds=args.kind, tags=args.tag)
    if args.additional:
        dataset = merge(dataset, *args.additional)
        print("Multiple positions", dataset[1]["multiple"], flush=True)
    if args.turn_shares:
        rows, metadata, digest = dataset
        adjusted, bands = reweight_turns(rows, args.turn_shares)
        dataset = adjusted, dict(metadata, turnShares=bands), digest
        print("Ranking weight by own turn", bands, flush=True)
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
