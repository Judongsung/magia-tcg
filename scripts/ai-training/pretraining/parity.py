"""End-to-end score check with the unmodified TypeScript decision compiler."""
import json
from pathlib import Path
import subprocess

import torch
from .model import partitions
from .storage import checked, encode, save, sha
from .streams import remap

SAMPLES = 64


def sample(workers, plan):
    # Reuse a training block for export verification, never to select the policy.
    spec = next(b for b in plan["blocks"] if b["kind"] == "games" and b["rows"])
    batch = workers.block(spec)
    if sha(encode(batch["columns"])) != spec["columns"]:
        raise ValueError("Parity vocabulary changed")
    batch["records"] = batch["records"][:SAMPLES]
    ids = {name: i for i, name in enumerate(plan["vocabulary"])}
    remap(batch, [ids[name] for name in batch["columns"]])
    return batch["records"]


@torch.no_grad()
def verify(net, root, record, rows):
    policy = checked(root/"policy.json", record["policy"])
    table = net.definition_table()
    tests = []
    for part in partitions(rows, 8):
        scores, _, _ = net(part, table)
        for row, values in zip(part, scores, strict=True):
            tests.append(dict(packet=row["packet"], expected=values[:row["count"]].tolist()))
    command = ["node", str(Path(__file__).with_suffix(".mjs")), str(policy)]
    result = json.loads(subprocess.check_output(command, input=encode(tests)))
    save(root/"parity.json", dict(result, policy=record["policy"]))
    print(root.name, "TypeScript score audit", result, flush=True)
    return result
