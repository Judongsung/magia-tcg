"""Measure training loss separately from the validation-only stage A selection."""
import argparse
import json
from pathlib import Path

import torch
from torch.nn.functional import cross_entropy

from stage_a import BASE, VIEW, MICRO, EPOCHS, Control, Residual, MappedDataset, digest, read_view, save


@torch.no_grad()
def measure(view, run, epoch):
    if digest(view) != VIEW:
        raise ValueError("Wrong training view")
    models = {}
    for kind in ("regions", "control"):
        directory = run / kind
        path = directory / f"epoch-{epoch}.json"
        record = json.loads((directory / "metrics.json").read_bytes())
        if (record["config"]["view"] != VIEW or record["config"]["policy"] != BASE
                or record["epochs"][str(epoch)]["sha256"] != digest(path)):
            raise ValueError("Checkpoint mismatch")
        models[kind] = Residual.load(path, BASE) if kind == "regions" else Control(json.loads(path.read_bytes())).eval()
    data = MappedDataset(view, read_view(view), "train")
    result = {k: dict(loss=0., correct=0, changed=0) for k in ["base", *models]}
    for ids in torch.arange(data.size).split(MICRO):
        features, pad = data.batch(ids)
        baseline = pad(features[3]).argmax(1)
        for name, row in result.items():
            logits = pad(features[3] if name == "base" else models[name](*features))
            losses = cross_entropy(logits, data.selected[ids], reduction="none")
            picks = logits.argmax(1)
            row["loss"] += float((losses * data.weights[ids]).sum()) / data.size
            row["correct"] += int((picks == data.selected[ids]).sum())
            row["changed"] += int((picks != baseline).sum())
    save(run / f"train-{epoch}.json", result)
    print(epoch, result)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("view", type=Path)
    parser.add_argument("run", type=Path)
    parser.add_argument("epoch", type=int, choices=range(1, EPOCHS + 1))
    args = parser.parse_args()
    measure(args.view, args.run, args.epoch)
