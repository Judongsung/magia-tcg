"""Replay existing sampled games to construct DAE training inputs."""
import argparse
from pathlib import Path

from dae.encode import restore


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("output", type=Path)
    parser.add_argument("folders", type=Path, nargs="+")
    parser.add_argument("--pilot", action="store_true")
    args = parser.parse_args()
    restore(args.output, args.folders, args.pilot)


if __name__ == "__main__":
    main()
