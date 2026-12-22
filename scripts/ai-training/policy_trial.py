"""Independent model, optimizer and checkpoint state for a shared decision stream."""

import copy

import numpy as np

FIRST = "first"
BEST = "best"
LITERAL = "C"
STRUCTURAL = "D"


class Trial:
    def __init__(self, params, cards, head, forecast, optimizer, report, out):
        self.params = params
        self.cards = cards
        self.head = head
        self.forecast = forecast
        self.optimizer = optimizer(params)
        self.card_optimizer = optimizer(cards.params) if cards else None
        self.head_optimizer = optimizer([head]) if head is not None else None
        self.forecast_optimizer = optimizer(forecast.params) if forecast is not None else None
        self.snapshots = {}
        self.card_snapshots = {}
        self.best_head = None
        self.best_loss = float("inf")
        self.report = report
        self.out = out

    def literal_variant(self, optimizer):
        cards = self.cards.literal_variant()
        forecast = copy.copy(self.forecast)
        if forecast is not None:
            # Share the large outcome labels, never the prediction head.
            forecast.params = [p.copy() for p in self.forecast.params]
        head = None if self.head is None else self.head.copy()
        report = copy.deepcopy(self.report)
        report["entities"]["definitions"].update(sha256=cards.definitions.digest, columns=cards.definitions.shape[0])
        report["variant"] = LITERAL
        self.report["variant"] = STRUCTURAL
        parent = self.out
        self.out = parent / STRUCTURAL
        self.out.mkdir()
        other = parent / LITERAL
        other.mkdir()

        return Trial([p.copy() for p in self.params], cards, head, forecast, optimizer, report, other)

    def model(self):
        return self.params, self.cards, self.head, self.forecast

    def update(self, grads, decay):
        if self.forecast is not None:
            n = len(self.forecast.params)
            self.forecast_optimizer.update(self.forecast.params, grads[-n:])
            del grads[-n:]
        if self.head is not None:
            self.head_optimizer.update([self.head], [grads.pop()])
        if decay:
            for index in (0, 2, 4):
                grads[index] += decay * self.params[index]
        self.optimizer.update(self.params, grads[:len(self.params)])
        self.card_optimizer.update(self.cards.params, grads[len(self.params):])

    def validate(self, scores, epoch, checkpoints, patience):
        if not np.isfinite(scores["loss"]):
            raise FloatingPointError("Non-finite validation loss")
        prefix = self.report.get("variant", "")
        print(f"{prefix} Epoch {epoch} validation {scores['loss']:.5f} agreement {scores['agreement']:.2%}".lstrip(),
              flush=True)
        self.report["validation"].append(scores)
        keys = []
        if epoch == 1 or epoch in checkpoints:
            keys.append(FIRST if epoch == 1 else f"epoch-{epoch}")
        if scores["loss"] < self.best_loss:
            self.best_loss = scores["loss"]
            self.report["bestEpoch"] = epoch
            keys.append(BEST)
            if self.head is not None:
                self.best_head = self.head.copy()
        for key in keys:
            self.snapshots[key] = [v.copy() for v in self.params]
            if self.cards:
                self.card_snapshots[key] = [v.copy() for v in self.cards.params]

        return epoch >= max(checkpoints, default=0) and epoch - self.report["bestEpoch"] >= patience
