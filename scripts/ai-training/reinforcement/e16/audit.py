"""Check live CPU and TypeScript scores, plus cached observations for the same positions."""
import argparse
import json
from pathlib import Path

import torch

from cache import INDEX, MICRO, save, verify
from model import Encoder, Residual, digest
from fit import Dataset

TOLERANCE = 1e-4
SAMPLES = 145


@torch.no_grad()
def audit(base, run):
    root = run / "cache"
    manifest = json.loads((root / INDEX).read_bytes())
    verify(root, manifest)
    policy = digest(base)
    if policy != manifest["plan"]["policy"]:
        raise ValueError("Wrong E12-C policy")
    validation = Dataset(root, manifest, "validation")
    games = [g for g in manifest["plan"]["games"] if g["split"] == "validation"]
    keys = [g["hash"] for g in games for _ in range(g["decisions"])]
    lookup = {(key, int(label[2])): i for i, (key, label) in enumerate(zip(keys, validation.labels, strict=True))}
    encoder = Encoder(base)
    metrics = json.loads((run / "model/metrics.json").read_bytes())
    if metrics["sha256"] != digest(run / "model/epoch-1.json") or metrics["policy"] != policy:
        raise ValueError("Wrong trained checkpoint")
    initial, trained = [Residual.load(run / "model" / name, policy) for name in ("initial.json", "epoch-1.json")]
    rows = [json.loads(line) for line in (run / "audit.jsonl").read_bytes().splitlines()]
    errors = {}
    ties = []
    checked = set()
    changed = 0
    shared_mismatches = 0
    total = 0

    def check(name, x, y):
        if x.shape != y.shape or not torch.isfinite(x).all() or not torch.isfinite(y).all():
            raise ValueError(f"Invalid {name}")
        errors[name] = max(errors.get(name, 0.), float((x-y).abs().max()))

    def compare_choices(row, stage, logits, reference):
        actual, expected = int(logits.argmax()), int(reference.argmax())
        if actual != expected:
            ties.append(dict(stage=stage, id=row["id"], step=row["step"], python=actual, typescript=expected,
                             pythonGap=float(logits[actual] - logits[expected]),
                             typescriptGap=float(reference[expected] - reference[actual])))

    for start in range(0, len(rows), MICRO):
        batch = rows[start:start + MICRO]
        for row, values in zip(batch, encoder.encode(batch), strict=True):
            regions, actions, context, scores = values
            total += len(scores)
            args = (regions[None], actions, context[None], scores, torch.zeros(len(scores), dtype=torch.long))
            before = initial(*args)
            after = trained(*args)
            if not torch.equal(before, scores):
                raise ValueError("Initial residual changed E12-C")
            for key, x in (("regions", regions), ("actions", actions), ("context", context),
                           ("expected", before), ("after", after)):
                check(key, x.flatten(), torch.tensor(row[key], dtype=torch.float32))
            # Hold the encoder output fixed to isolate the exported residual from FP32 pooling ties.
            shared = trained(torch.tensor([row["regions"]]), torch.tensor(row["actions"]).view(len(scores), -1),
                             torch.tensor([row["context"]]), torch.tensor(row["expected"]), args[-1])
            check("sameFeatures", shared, torch.tensor(row["after"]))
            shared_mismatches += int(shared.argmax() != torch.tensor(row["after"]).argmax())
            compare_choices(row, "expected", before, torch.tensor(row["expected"]))
            compare_choices(row, "after", after, torch.tensor(row["after"]))
            changed += int(before.argmax() != after.argmax())
            if row["id"].startswith("fixed/"):
                continue
            i = lookup[row["id"], row["step"]]
            if row["order"] != validation.orders[i].decode() or i in checked:
                raise ValueError("Changed candidate order or repeated sample")
            checked.add(i)
            features, _ = validation.batch(torch.tensor([i]))
            for key, x, y in zip(("regions", "actions", "context", "scores"), features[:4], args[:4], strict=True):
                check("cache_" + key, x, y)
            check("cache_after", trained(*features), after)
    samples = dict(held=len(checked), fixed=len(rows)-len(checked), candidates=total, changed=changed,
                   sameFeatureMismatches=shared_mismatches, mismatches=ties)
    ties = []
    changed = 0
    nonuniform = 0
    scored = [json.loads(line) for line in (run / "validation.jsonl").read_bytes().splitlines()]
    for ids in torch.arange(validation.size).split(MICRO):
        features, _ = validation.batch(ids)
        lengths = validation.counts[ids].tolist()
        original = features[3].split(lengths)
        predicted = trained(*features).split(lengths)
        for i, before, after in zip(ids.tolist(), original, predicted, strict=True):
            row = scored[i]
            if lookup[row["id"], row["step"]] != i or validation.orders[i].decode() != row["order"]:
                raise ValueError("Validation order differs from cache")
            old, new = torch.tensor(row["before"]), torch.tensor(row["after"])
            check("validationBefore", before, old)
            check("validationAfter", after, new)
            compare_choices(row, "expected", before, old)
            compare_choices(row, "after", after, new)
            changed += int(old.argmax() != new.argmax())
            correction = new - old
            nonuniform += int(correction.max() > correction.min())
    full = dict(decisions=len(scored), candidates=len(validation.scores), changed=changed, nonuniform=nonuniform, mismatches=ties)
    result = dict(samples=samples, errors=errors, validation=full)
    print(samples, errors, "Full validation changed:", changed, "Cross-runtime disagreements:", len(ties))
    save(run / "parity.json", result)
    # The plan requires exact initial preservation within each engine and reports near ties separately.
    for item in samples["mismatches"] + ties:
        if max(item["pythonGap"], item["typescriptGap"]) >= TOLERANCE:
            raise ValueError("Non-tie policy disagreement")
    for cases in (samples["mismatches"], ties):
        original = {(x["id"], x["step"], x["python"], x["typescript"]) for x in cases if x["stage"] == "expected"}
        for item in cases:
            if item["stage"] == "after" and (item["id"], item["step"], item["python"], item["typescript"]) not in original:
                raise ValueError("New cross-runtime disagreement after training")
    if (not nonuniform or len(checked) != SAMPLES or len(rows) <= SAMPLES or len(scored) != validation.size
            or max(errors.values()) >= TOLERANCE or shared_mismatches):
        raise ValueError("E16 parity failed")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("policy", type=Path)
    parser.add_argument("run", type=Path)
    args = parser.parse_args()
    audit(args.policy, args.run)
