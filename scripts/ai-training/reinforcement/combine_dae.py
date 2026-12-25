"""Combine immutable DAE blocks before fitting the training-only input scales."""
import argparse
from pathlib import Path
import shutil
from time import monotonic

from parity import TOLERANCE
from dae.dataset import archive, write_dataset
from dae.encode import COMPLETE, SOURCE, save_json
from optimizer import checksum


def combine(inputs, output):
    if len(inputs) < 2 or output.exists():
        raise ValueError("Expected at least two DAE archives and a new output path")
    caches = [archive(folder) for folder in inputs]
    common = {k: v for k, v in caches[0].source.items() if k not in ("sources", "count")}
    sources = []
    seeds = set()
    for cache in caches:
        fields = {k: v for k, v in cache.source.items() if k not in ("sources", "count")}
        if common != fields:
            raise ValueError(f"Incompatible policy, encoder or collection settings in {cache.folder}")
        if sum(s["count"] for s in cache.source["sources"]) != cache.source["count"]:
            raise ValueError("Source game count mismatch")
        sources.extend(cache.source["sources"])
        for marker in cache.markers:
            if not 0 <= marker["maxError"] < TOLERANCE or seeds.intersection(marker["seeds"]):
                raise ValueError("Invalid candidate scores or overlapping seeds")
            seeds.update(marker["seeds"])
    if len({s["schedule"] for s in sources}) != len(sources):
        raise ValueError("Repeated collection schedule")

    # A combined manifest defines a new order. Do not silently resume it as a globally sorted replay.
    parts = [cache.digest for cache in caches]
    output.mkdir(parents=True)
    save_json(output / SOURCE, dict(common, sources=sources, count=len(seeds) * 2, parts=parts))
    source = checksum(output / SOURCE)
    offset = 0
    markers = []
    for cache in caches:
        for marker in cache.markers:
            path = cache.folder / f"block-{marker['offset']}.npz"
            target = output / f"block-{offset}.npz"
            # Only link immutable, pre-normalization tensors. Each archive owns its own metadata.
            if path.stat().st_dev == output.stat().st_dev:
                target.hardlink_to(path)
            else:
                shutil.copyfile(path, target)
            if checksum(target) != marker["digest"]:
                raise ValueError(f"Corrupt DAE block {path}")
            updated = dict(marker, offset=offset, source=source)
            markers.append(updated)
            save_json(target.with_suffix(".json"), updated)
            offset += marker["count"]
        print("Validated", offset, "games", flush=True)
    save_json(output / COMPLETE, dict(source=source, markers=markers, count=offset))

    return archive(output)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    parser.add_argument("inputs", nargs="+", type=Path)
    args = parser.parse_args()
    start = monotonic()
    cache = combine(args.inputs, args.output / "encoded")
    write_dataset(cache, args.output / "inputs")
    print("Combined and normalized", cache.source["count"], "games in", monotonic()-start, "seconds")


if __name__ == "__main__":
    main()
