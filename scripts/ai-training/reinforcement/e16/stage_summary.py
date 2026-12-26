"""Verify the six stage A checkpoints against live TypeScript replays and paired validation data."""
import argparse
import json
from pathlib import Path

import numpy as np
import torch

from stage_a import BASE, EPOCHS, MICRO, SEED, TOLERANCE, VIEW, Control, MappedDataset, Residual, digest, export, read_view, save

KINDS = ("regions", "control")
DRAWS = 20000


def prepare(base, run):
    if digest(base) != BASE:
        raise ValueError("Wrong original policy")
    torch.manual_seed(SEED)
    export(Residual(), base, BASE, run / "initial-regions.json")
    export(Control(json.loads(base.read_bytes())), base, BASE, run / "initial-control.json")


def check_control(base, model, initial=False):
    """Only the two output layers and their mean-context projection may change."""
    original = json.loads(base.read_bytes())
    saved = json.loads(model.read_bytes())
    for first, second in [(original["context"], saved["context"]),
                          *zip(original["layers"][1:], saved["layers"][1:], strict=True)]:
        for key in ("weights", "bias"):
            if key in first:
                if initial and not torch.equal(torch.tensor(first[key]), torch.tensor(second[key])):
                    raise ValueError("Control initialization differs")
                second[key] = first[key]
    if saved != original:
        raise ValueError("Changed frozen weights")


def restore_heads(base, run):
    check_control(base, run / "initial-control.json", True)
    heads = {}
    expected = {}
    config = None
    for kind in KINDS:
        root = run / kind
        record = json.loads((root / "metrics.json").read_bytes())
        current = record["config"].copy()
        if (current.pop("kind") != kind or current["policy"] != BASE or current["view"] != VIEW
                or (config and current != config)):
            raise ValueError("Mismatched training configuration")
        config = current
        expected["base"] = record["initial"]["loss"][0]
        for epoch in range(1, EPOCHS + 1):
            name = kind + str(epoch)
            row = record["epochs"][str(epoch)]
            path = root / f"epoch-{epoch}.json"
            if digest(path) != row["sha256"]:
                raise ValueError("Checkpoint digest mismatch")
            if kind == "control":
                check_control(base, path)
                heads[name] = Control(json.loads(path.read_bytes())).eval()
            else:
                heads[name] = Residual.load(path, BASE)
            expected[name] = row["validation"]["loss"][1]

    return heads, expected


def tactics(run, ids):
    cases = json.loads((run / "tactics.json").read_bytes())
    required = {*ids, "fixed/spell-finish.json", "fixed/two-attack-finish.json"}
    if len(cases) != len(required) or {c["id"] for c in cases} != required:
        raise ValueError("Missing or duplicate winning turn")

    return {c["id"]: {name for name, outcome in c["results"].items() if outcome["won"]} for c in cases}


def interval(difference, draws):
    low, high = np.quantile(difference[draws].mean(1), [.025, .975])

    return dict(mean=difference.mean(), lower=low, upper=high, better=int((difference < 0).sum()))


def select(stats, kind):
    eligible = [name for name, row in stats.items() if name.startswith(kind) and not row["missed"]]

    return min(eligible, key=lambda k: stats[k]["loss"]) if eligible else None


@torch.no_grad()
def summarize(view, base, run):
    if digest(view) != VIEW or digest(base) != BASE:
        raise ValueError("Wrong dataset or model")
    heads, expected = restore_heads(base, run)
    record = read_view(view)
    data = MappedDataset(view, record, "validation")
    games = [g for g in record["games"] if g["split"] == "validation"]
    keys = [g["hash"] for g in games for _ in range(g["decisions"])]
    wins = tactics(run, keys)
    rows = [json.loads(line) for line in (run / "validation.jsonl").read_bytes().splitlines()]
    if len(rows) != data.size:
        raise ValueError("Incomplete replay")
    for i, row in enumerate(rows):
        pair = data.pair[i]
        order = data.mapped(pair)["orders"][i - data.first[pair]].decode()
        if (row["order"] != order or keys[i] != row["id"] or row["step"] != data.labels[i, 2].item()
                or row["target"] != data.selected[i].item() or set(row["scores"]) != set(expected)):
            raise ValueError(f"Misaligned decision {i}")
    stats = {}
    pairs = {}
    draws = np.random.default_rng(SEED).integers(len(games)//2, size=(DRAWS, len(games)//2))
    for name in expected:
        error = 0.
        ties = []
        losses = []
        choices = []
        for ids in torch.arange(data.size).split(MICRO):
            features, pad = data.batch(ids)
            values = features[3] if name == "base" else heads[name](*features)
            losses.extend(torch.nn.functional.cross_entropy(pad(values), data.selected[ids], reduction="none").tolist())
            for i, scores in zip(ids.tolist(), values.split(data.counts[ids].tolist()), strict=True):
                other = torch.tensor(rows[i]["scores"][name], dtype=torch.float32)
                if scores.shape != other.shape or not torch.isfinite(scores).all() or not torch.isfinite(other).all():
                    raise ValueError("Invalid scores")
                error = max(error, float((scores - other).abs().max()))
                a, b = int(scores.argmax()), int(other.argmax())
                choices.append(b)
                if a != b:
                    gap = max(float(scores[a]-scores[b]), float(other[b]-other[a]))
                    ties.append(dict(id=keys[i], step=rows[i]["step"], python=a, typescript=b, gap=gap))
        lengths = [g["decisions"] for g in games]
        by_game = np.array([part.mean() for part in np.split(np.array(losses), np.cumsum(lengths)[:-1])])
        pairs[name] = by_game.reshape(-1, 2).mean(1)
        if (abs(expected[name] - pairs[name].mean()) > 1e-6 or error >= TOLERANCE
                or any(t["gap"] >= TOLERANCE for t in ties)):
            raise ValueError(f"Check score parity for {name}, max error {error}")
        picks = np.array(choices)
        correct = picks == data.selected.numpy()
        if name == "base":
            baseline, matched = picks, correct
        stats[name] = dict(loss=expected[name], correct=int(correct.sum()), changed=int((baseline != picks).sum()),
                           gained=int((correct & ~matched).sum()), lost=int((matched & ~correct).sum()),
                           fixed=sum(name in s for k, s in wins.items() if k.startswith("fixed/")),
                           validation=sum(name in s for k, s in wins.items() if not k.startswith("fixed/")),
                           missed=[k for k, s in wins.items() if "base" in s and name not in s],
                           recovered=[k for k, s in wins.items() if "base" not in s and name in s],
                           maxError=error, ties=ties, vsBase=interval(pairs[name]-pairs["base"], draws))
        print(name, {k: v for k, v in stats[name].items() if k != "ties"}, len(ties))
    selected = {kind: select(stats, kind) for kind in KINDS}
    comparison = None
    if all(selected.values()):
        comparison = interval(pairs[selected["regions"]] - pairs[selected["control"]], draws)
    save(run / "summary.json", dict(models=stats, selected=selected, vsControl=comparison,
                                    validationPairs={k: v.tolist() for k, v in pairs.items()}, draws=DRAWS))
    print(selected, comparison)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("view", type=Path)
    parser.add_argument("base", type=Path)
    parser.add_argument("run", type=Path)
    parser.add_argument("--prepare", action="store_true")
    args = parser.parse_args()
    if args.prepare:
        prepare(args.base, args.run)
    else:
        summarize(args.view, args.base, args.run)
