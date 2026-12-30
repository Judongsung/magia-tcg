"""Once-only held-out evaluation of complete logs. No updating from these labels."""
from collections import Counter
import time

import numpy as np
import torch
from torch.nn import functional as F

from turnDifference.data import VALIDATION
from .dataset import Episodes, CLASSES, TERMINAL, HORIZONS, decode
from .objective import EpisodeHead, OBJECTIVES, priors

REFERENCE = "e32-a-552b816"
CONTROL = "E31-A"
PREVIOUS = "E32"
CURRENT = "E33"


def outcome_counts(truth, scores, confusion, name):
    pred = scores.argmax(1)
    n = scores.shape[1]
    counts = torch.bincount(truth * n + pred, minlength=n*n)
    confusion[name] += counts.numpy().reshape(n, n)


class Metrics:
    def __init__(self, head, stats):
        self.head = head
        self.priors = list(priors(stats))
        self.confusion = {k: np.zeros((len(p), len(p)), dtype=np.int64)
                          for k, p in zip(OBJECTIVES, self.priors, strict=True)}
        self.board = {k: Counter() for k in HORIZONS}
        self.nll = Counter()
        self.prior_loss = Counter()
        self.rows = 0

    def add(self, selected, goals):
        target, mask, outcome = self.head.targets(goals)
        values, logits = self.head(selected)
        error = F.smooth_l1_loss(values, target, reduction="none")
        zero = F.smooth_l1_loss(torch.zeros_like(target), target, reduction="none")
        self.rows += len(selected)
        for j, name in enumerate(HORIZONS):
            valid = mask[:, j]
            changed = valid & (target[:, j] != 0)
            self.board[name].update(dict(count=int(valid.sum()), changed=int(changed.sum()),
                correct=int(((values[:, j]*target[:, j] > 0) & changed).sum()),
                loss=float(error[:, j][valid].sum()), zero=float(zero[:, j][valid].sum())))
        for key, y, pred, baseline in zip(OBJECTIVES, outcome.T, logits, self.priors, strict=True):
            self.nll[key] += float(F.cross_entropy(pred, y, reduction="sum"))
            self.prior_loss[key] -= float(baseline[y].sum())
            outcome_counts(y, pred, self.confusion, key)

    def report(self):
        boards, predictions = {}, {}
        for name, v in self.board.items():
            boards[name] = dict(observed=v["count"], changed=v["changed"],
                mean=v["loss"]/v["count"] if v["count"] else None,
                zero=v["zero"]/v["count"] if v["count"] else None,
                direction=v["correct"]/v["changed"] if v["changed"] else None)
        for name, table in self.confusion.items():
            assert table.sum() == self.rows
            predictions[name] = dict(logLoss=self.nll[name]/self.rows, trainPrior=self.prior_loss[name]/self.rows,
                                     classes=CLASSES if name in HORIZONS else TERMINAL, confusion=table.tolist())

        return dict(decisions=self.rows, board=boards, outcome=predictions)


def summarize_pairwise(engine):
    path = engine.O / "validation-forecast.json"
    common = engine.read(path)
    # The archived E32 pair evaluator uses slot B. Name its current meaning explicitly.
    for group in ("all", "quiet"):
        report = common["metrics"][group]
        common["metrics"][group] = {k.replace("e32Ridge", "e33Ridge"): v for k, v in report.items()}
    engine.save(engine.O / "e33-paired-forecast.json", common)


@torch.no_grad()
def evaluate(engine):
    data = Episodes(engine.J, VALIDATION)
    stats = engine.read(engine.O / "episodes-order.json")["weights"]
    if data.fields != stats["fields"] or data.counts["eligible"] != 163790:
        raise ValueError("Different evaluation split or schema")
    head = EpisodeHead.load(engine.H / "episodes.npz", stats)
    metrics = Metrics(head, stats)
    baseline = engine.J.parent / REFERENCE
    models = {CONTROL: engine.H / "A.json", PREVIOUS: baseline / "models/B.json", CURRENT: engine.H / "B.json"}
    params = {}
    for name, path in models.items():
        actor = engine.read(path)
        params[name] = (engine.parameters("A" if name == CONTROL else "B", actor), engine.tensor(engine.matrix(actor)))
    if engine.digest(models[PREVIOUS]) != engine.read(baseline / "results/trained.json")["B"]["sha"]:
        raise ValueError("E32 reference is not the saved B model")
    training = {r["seed"] for r in engine.rows(engine.O / "train-input.jsonl")}
    seeds = set()
    changed = []
    order = [CONTROL, PREVIOUS, CURRENT]
    cells = Counter()
    decisions = candidates = 0
    begin = time.monotonic()
    for i, part in enumerate(data.entries):
        for batches, seq, indices, subset, _ in data.packed(engine, i):
            tops = {}
            for key, (p, gate) in params.items():
                vectors = [] if key == CURRENT else None
                features = engine.features(batches, p, seq, representations=vectors)
                logits = engine.scores(features, gate, seq, True).numpy()
                if not np.isfinite(logits).all():
                    raise ArithmeticError("Non-finite held-out scores")
                tops[key] = [int(logits[a:b].argmax()) for a, b in zip(seq[2], seq[2][1:])]
                if vectors is not None:
                    metrics.add(vectors[0].index_select(0, indices), decode(subset, len(data.fields)))
            candidates += len(logits)
            decisions += len(subset)
            for j, row in enumerate(subset):
                seeds.add(row["seed"])
                cells[row["cell"]] += 1
                choice = {k: tops[k][j] for k in order}
                if len(set(choice.values())) > 1:
                    changed.append(dict(batch=part["key"][:3], **{f: row[f] for f in (
                        "matchId", "seed", "step", "turn", "owner", "cell", "selected")}, top=choice))
        if (i+1) % 10 == 0:
            print("held-out", i+1, "/", len(data.entries), decisions, "elapsed", round(time.monotonic()-begin), flush=True)
    if seeds & training or len(seeds) != 1027 or cells != data.cells or decisions != 163790 or candidates != 1735434:
        raise ValueError("Evaluation coverage mismatch")
    comparisons = {x+" vs "+y: sum(r["top"][x] != r["top"][y] for r in changed)
                   for x, y in [(PREVIOUS, CONTROL), (CURRENT, CONTROL), (CURRENT, PREVIOUS)]}
    engine.save(engine.O / "episode-validation.json", dict(**metrics.report(), candidates=candidates,
                                                          seeds=len(seeds), changed=comparisons))
    engine.save(engine.O / "episode-changes.json", changed)
    summarize_pairwise(engine)
    print("held-out top changes", comparisons, flush=True)
