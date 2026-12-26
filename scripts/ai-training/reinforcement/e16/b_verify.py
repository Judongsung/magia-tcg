"""Bind stage B to its saved checkpoints and audit only the metadata of the proposed schedule."""
import argparse
from collections import Counter
from pathlib import Path

import torch

from b_cache import A_HASH, BASE, SHARDS, digest, read, require, save
from b_sources import rows
from b_train import EPOCH, SEED
from model import Residual
from stage_a import VIEW

CONTROL = "3dbcd6c78b08bdbecd448bdd61cd1026b087d0d367614fc69713b825f1ff1c94"
SCHEDULE = "7f4fb89bb31d090e2db75c0132f7809109c95a0e393dcdf990a28739b8750843"


def verify(private, base, stage, view, run):
    meta = read(run/"model/metrics.json")
    config = meta["config"]
    require(digest(base) == BASE and digest(stage/"control/epoch-3.json") == CONTROL and digest(view) == VIEW
            and digest(stage/"regions/epoch-1.json") == A_HASH == config["a"], "Changed reference")
    require([digest(run/f"e13-{i}.json") for i in range(SHARDS)] == config["data"], "Changed E13 cache")
    path = run/"model"/EPOCH
    require(meta["sha256"] == digest(path), "Wrong saved B")
    model = Residual.load(path,BASE)
    check = torch.load(run/"model/progress.pt",weights_only=True,map_location="cpu")
    require(check["key"] == config and check["step"] == len(meta["steps"]) == 41 and
            all(int(s["step"]) == 41 for s in check["optimizer"]["state"].values()), "Wrong optimizer state")
    require(torch.equal(check["order"],torch.randperm(20829,generator=torch.Generator().manual_seed(SEED)))
            and all(torch.equal(v,check["model"][k]) for k,v in model.state_dict().items()), "Mismatched restart or export")
    splits = {"train":set(), "validation":set()}
    for i in range(SHARDS):
        for r in read(run/f"decisions-{i}.json"):
            splits[r["split"]].add(r["seed"])
    imitation = {g["seed"] for g in read(view)["games"]}
    require(splits["train"].isdisjoint(splits["validation"]) and imitation.isdisjoint(set.union(*splits.values())),
            "Overlapping fixtures")
    root = private/"references"
    manifest = root/"e12-diverse/test.json"
    previous = root/"e15-2048-4ca4076"
    plan = read(manifest)
    status = read(previous/"hellfire/verified.json")
    info = read(run/"readiness.json")
    require(digest(manifest)==SCHEDULE==info["schedule"] and info["catalog"]==status["catalog"]==plan["catalog"]
            and status["models"]["base"]==BASE, "Unverified historical metadata")
    # Project the old schedule down to seat assignments. Never use historical scores.
    fields = ("mid","seed","owner","first","tier")
    seats = [{k:r[k] for k in fields} for r in rows(previous/"games.jsonl") if r["run"]=="test"]
    require(len(seats)==576 and Counter((r["owner"],r["first"]) for r in seats)
            == Counter({(o,f):144 for o in (0,1) for f in (True,False)}), "Incomplete seat assignment")
    for i, row in enumerate(seats):
        item = plan["schedule"][i//2]
        require(row["mid"] == i+1 and row["tier"] == item["tier"] and row["seed"] == item["seed"] and
                row["first"] == (row["owner"] == i%2) and row["owner"] == seats[i-i%2]["owner"], "Seat mismatch")
    held = {r["seed"] for r in seats}
    require(held.isdisjoint(imitation | set.union(*splits.values())), "Held-out seed overlap")
    save(run/"seats.json",seats)
    print("Verified 41 updates, checkpoints, splits and 576 seat assignments")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for key in ("private","base","stage","view","run"):
        parser.add_argument(key,type=Path)
    args = parser.parse_args()
    verify(args.private,args.base,args.stage,args.view,args.run)
