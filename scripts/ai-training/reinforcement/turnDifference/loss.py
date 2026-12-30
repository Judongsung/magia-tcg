"""Training-only prediction of endpoint differences. Never add outputs to policy scores."""
from math import cos, pi

import numpy as np
import torch
from torch.nn import functional as F

from .data import scaling, signed_log

AUX_SEED = 62032
BOARD_WEIGHT = .05
END_WEIGHT = .05
RATES = (.001, .05)
PSEUDOCOUNT = .5
NORM_LIMIT = .5
INITIAL_STD = .001
MIN_EPSILON = 1e-6
DAMPING = .1


def damping(activations):
    norms = np.linalg.norm(activations, axis=1)
    if not np.isfinite(norms).all() or not (norms > 0).any():
        raise ValueError("No finite nonzero training embeddings")

    return max(MIN_EPSILON, float(np.median(norms[norms > 0])) * DAMPING)


def normalize(x, epsilon):
    return x / (x.square().sum(-1, keepdim=True) + epsilon**2).sqrt()


def prior_logits(data):
    counts = np.bincount(data.end.ravel(), minlength=len(data.classes))
    smoothed = torch.from_numpy(np.log(counts + PSEUDOCOUNT))

    return smoothed - smoothed.mean()


class Forecast(torch.nn.Module):
    def __init__(self, width, fields, classes, epsilon):
        super().__init__()
        rng = torch.Generator().manual_seed(AUX_SEED)

        def weights(count):
            x = torch.randn(width, count, dtype=torch.float64, generator=rng)

            return torch.nn.Parameter(x * INITIAL_STD)

        self.epsilon = epsilon
        self.board = weights(fields)
        self.result = weights(classes)
        self.bias = torch.nn.Parameter(torch.zeros(classes, dtype=torch.float64))

    def forward(self, first_two):
        h = normalize(first_two, self.epsilon)
        diff = (h[:, 1] - h[:, 0]) @ self.board

        return diff, h @ self.result + self.bias


def per_field(errors, mask):
    count = mask.sum(0)
    sums = torch.where(mask, errors, 0.).sum(0)

    return sums / count.clamp_min(1)


def losses(prediction, logits, target, mask, outcomes):
    present = mask.any(0)
    scores = per_field(F.smooth_l1_loss(prediction, target, reduction="none"), mask)
    board = scores.sum() / present.sum().clamp_min(1)
    terminal = F.cross_entropy(logits.flatten(0, 1), outcomes.flatten())

    return board, terminal


def normalized_targets(data, scale, active):
    return torch.from_numpy(signed_log(data.delta) / scale), torch.from_numpy(data.mask & active)


class TurnObjective:
    def __init__(self, data, embeddings, steps, rate):
        self.data = data
        self.steps = steps
        self.rate = rate
        self.scale, self.active = scaling(data.delta, data.mask)
        if not self.active.any():
            raise ValueError("No observed board differences")
        self.indices = torch.from_numpy(data.pair)
        self.outcomes = torch.from_numpy(data.end)
        self.target, self.mask = normalized_targets(data, self.scale, self.active)
        self.model = Forecast(embeddings.shape[1], len(data.fields), len(data.classes), damping(embeddings))
        with torch.no_grad():
            self.model.bias.copy_(prior_logits(data))
        self.optimizer = torch.optim.Adam(self.model.parameters(), lr=rate, foreach=False)
        self.track = {}
        self.diagnostics = []

    def compute(self, representations, step, row, shared):
        self.optimizer.zero_grad(set_to_none=True)
        diff, logits = self.model(representations[self.indices])
        board, terminal = losses(diff, logits, self.target, self.mask, self.outcomes)
        value = BOARD_WEIGHT * board + END_WEIGHT * terminal
        row.update(board=float(board.detach()), end=float(terminal.detach()), aux=float(value.detach()))
        if not torch.isfinite(value):
            raise ArithmeticError("Non-finite turn forecast loss")
        if shared and step in {0, self.steps // 2, self.steps - 2}:
            gradients = torch.autograd.grad(value, tuple(shared.values()), retain_graph=True)
            self.track = {k: (shared[k], g.detach()) for k, g in zip(shared, gradients, strict=True)}

        return value

    def update(self, step):
        for name, (p, gradient) in self.track.items():
            main = p.grad.detach() - gradient
            self.diagnostics.append(dict(step=step, parameter=name, main=float(main.norm()),
                                         auxiliary=float(gradient.norm()), cosine=float(F.cosine_similarity(
                                             main.flatten(), gradient.flatten(), dim=0))))
        self.track.clear()
        rate = self.rate * (1 + cos(pi * step / (self.steps - 1))) / 2
        self.optimizer.param_groups[0]["lr"] = rate
        torch.nn.utils.clip_grad_norm_(self.model.parameters(), NORM_LIMIT, error_if_nonfinite=True)
        self.optimizer.step()

    def save(self, path):
        with path.open("xb") as f:
            np.savez(f, fields=self.data.fields, classes=self.data.classes, epsilon=self.model.epsilon,
                     scale=self.scale, active=self.active, **{k: v.detach().numpy() for k, v in self.model.named_parameters()})


def calibrate(data, hidden, steps):
    """Tune only the throwaway 900 parameters on detached training features."""
    fixed = torch.from_numpy(hidden)
    trials = []
    for rate in RATES:
        aux = TurnObjective(data, hidden, steps, rate)
        trace = []
        for step in range(steps + 1):
            row = dict(step=step)
            value = aux.compute(fixed, step, row, {})
            if step in {0, steps // 2, steps}:
                trace.append(row)
            if step < steps:
                value.backward()
                aux.update(step)
        trials.append(dict(rate=rate, trace=trace))
    best = min(trials, key=lambda item: item["trace"][-1]["aux"])
    if best["trace"][-1]["aux"] >= best["trace"][0]["aux"]:
        raise ArithmeticError("Forecast head could not reduce the training loss")

    return dict(rate=best["rate"], trials=trials, prior=prior_logits(data).softmax(0).tolist())


def restore(path, data):
    with np.load(path, allow_pickle=False) as saved:
        if tuple(saved["fields"]) != data.fields or tuple(saved["classes"]) != data.classes:
            raise ValueError("Turn outcome schema mismatch")
        model = Forecast(saved["board"].shape[0], len(data.fields), len(data.classes), float(saved["epsilon"]))
        model.load_state_dict({k: torch.from_numpy(saved[k]) for k in model.state_dict()})

        return model, saved["scale"], saved["active"]
