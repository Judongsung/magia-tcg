"""Check an E16 view against its sources and optionally compare two local runs exactly."""
import argparse
import json
from pathlib import Path
import resource
import time

import torch

from cache import INDEX, MICRO, verify
from fit import Dataset, MappedDataset
from model import Residual, SEED
from store import confirm, read_view


def order(data, index):
    if isinstance(data, MappedDataset):
        pair = data.pair[index]

        return data.mapped(pair)["orders"][index - data.first[pair]]

    return data.orders[index]


@torch.no_grad()
def compare(left, right, model, other):
    if not torch.equal(left.labels, right.labels) or not torch.equal(left.weights, right.weights):
        raise ValueError("Different labels or game weights")
    for index in range(left.size):
        if order(left, index) != order(right, index):
            raise ValueError(f"Candidate order mismatch at {index}")
    permutation = torch.randperm(left.size, generator=torch.Generator().manual_seed(SEED))
    for ids in permutation.split(MICRO):
        x, pad = left.batch(ids)
        y, other_pad = right.batch(ids)
        if any(not torch.equal(a, b) for a, b in zip(x, y, strict=True)):
            raise ValueError("Different frozen features, scores or candidate groups")
        if model:
            before, after = pad(model(*x)), other_pad(other(*y))
            if not torch.equal(before, after) or not torch.equal(before.argmax(1), after.argmax(1)):
                raise ValueError("Different residual scores or choices")


def check(args):
    view = read_view(args.view)
    confirm(view, args.root, args.policy)
    policy = view["contract"]["policy"]
    if args.reference:
        legacy = args.reference.is_dir()
        if legacy:
            reference = json.loads((args.reference / INDEX).read_bytes())
            verify(args.reference, reference)
            if reference["plan"]["policy"] != policy:
                raise ValueError("Different pilot policy")
        else:
            reference = read_view(args.reference)
            if reference != view:
                raise ValueError("Different dataset views")
        model = Residual.load(args.head, policy) if args.head else None
        other = Residual.load(args.other_head, policy) if args.other_head else model
    for split in dict.fromkeys(g["split"] for g in view["games"]):
        start = time.perf_counter()
        data = MappedDataset(args.view, view, split)
        if args.reference:
            cls = Dataset if legacy else MappedDataset
            compare(data, cls(args.reference, reference, split), model, other)
        print(split, dict(games=data.games, decisions=data.size, candidates=data.candidates,
                          compared=bool(args.reference), seconds=time.perf_counter()-start,
                          pythonKiB=resource.getrusage(resource.RUSAGE_SELF).ru_maxrss))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("view", type=Path)
    parser.add_argument("policy", type=Path)
    parser.add_argument("--root", type=Path, default=Path("temp"))
    parser.add_argument("--reference", type=Path)
    parser.add_argument("--head", type=Path)
    parser.add_argument("--other-head", type=Path)
    args = parser.parse_args()
    if args.other_head and not args.head or args.head and not args.reference:
        parser.error("Comparing heads requires --reference and --head")
    check(args)
