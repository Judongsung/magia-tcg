"""Observed outcomes are auxiliary targets, not labels for the best legal action."""
from math import cos, pi

import numpy as np
import torch
from torch.nn import functional as F

from turnDifference.data import signed_log
from turnDifference.loss import normalize, NORM_LIMIT, PSEUDOCOUNT
from .dataset import HORIZONS, TERMINAL, CLASSES, TRAIN_SEED

RATE = .05
EMBEDDING = 32
TRUNK_SHARE = .10
WARMUP_STEPS = 4
INITIAL_STD = .001
CLASS_WIDTHS = (len(CLASSES),) * len(HORIZONS) + (len(TERMINAL),)
OBJECTIVES = (*HORIZONS, "final")


def priors(stats):
    for count, n in zip(stats["counts"], CLASS_WIDTHS, strict=True):
        values = torch.tensor(count[:n], dtype=torch.float64) + PSEUDOCOUNT

        yield (values / values.sum()).log()


class EpisodeHead(torch.nn.Module):
    """One linear readout per target. Only public pre-action embeddings are consumed."""
    def __init__(self, stats, epsilon):
        super().__init__()
        self.epsilon = float(epsilon)
        self.width = len(stats["fields"])
        self.board_width = len(HORIZONS) * self.width
        self.scale = np.asarray(stats["scale"])
        self.active = torch.tensor(np.asarray(stats["changed"]) > 0)
        rng = torch.Generator().manual_seed(TRAIN_SEED)
        size = self.board_width + sum(CLASS_WIDTHS)
        self.weight = torch.nn.Parameter(torch.randn(EMBEDDING, size, generator=rng, dtype=torch.float64) * INITIAL_STD)
        self.bias = torch.nn.Parameter(torch.cat([torch.zeros(self.board_width, dtype=torch.float64), *priors(stats)]))

    def forward(self, x):
        output = normalize(x, self.epsilon) @ self.weight + self.bias
        board = output[:, :self.board_width].reshape(-1, len(HORIZONS), self.width)
        logits = output[:, self.board_width:].split(CLASS_WIDTHS, dim=1)

        return board, logits

    def targets(self, goals):
        mask = torch.from_numpy(np.isfinite(goals.delta)) & self.active
        target = torch.from_numpy(signed_log(np.nan_to_num(goals.delta)) / self.scale)

        return target, mask, torch.from_numpy(goals.outcome)

    def objective(self, features, goals, weight):
        board, logits = self(features)
        target, mask, outcomes = self.targets(goals)
        field = F.smooth_l1_loss(board, target, reduction="none")
        visible = mask.sum(2)
        by_frame = torch.where(mask, field, 0.).sum(2) / visible.clamp_min(1)
        # Ignore terminal or wholly unobservable snapshots in the board loss.
        error = by_frame.sum(1) / (visible > 0).sum(1).clamp_min(1)
        classes = [F.cross_entropy(prediction, labels, reduction="none")
                   for prediction, labels in zip(logits, outcomes.T, strict=True)]
        loss = torch.stack([error, *classes]) @ weight
        if not torch.isfinite(loss).all():
            raise ArithmeticError("Non-finite full-game loss")

        return loss

    def save(self, path):
        with path.open("xb") as f:
            np.savez(f, weight=self.weight.detach().numpy(), bias=self.bias.detach().numpy(), epsilon=self.epsilon)

    @classmethod
    def load(cls, path, stats):
        with np.load(path, allow_pickle=False) as z:
            head = cls(stats, z["epsilon"].item())
            head.load_state_dict({k: torch.from_numpy(z[k]) for k in head.state_dict()})

        return head.eval()


def step_head(optimizer, step, active_steps):
    rate = RATE * (1 + cos(pi * step / active_steps)) / 2
    optimizer.param_groups[0]["lr"] = rate
    raw = torch.nn.utils.clip_grad_norm_(optimizer.param_groups[0]["params"], NORM_LIMIT, error_if_nonfinite=True)
    optimizer.step()

    return dict(rate=rate, rawNorm=float(raw))


def trunk_share(step):
    # Let the randomly initialized readout learn before normalizing its gradient.
    return TRUNK_SHARE * min(1., step / WARMUP_STEPS)


@torch.no_grad()
def add_gradients(base, extra, share=TRUNK_SHARE):
    """Mix before the existing group clip. Scalars and policy-only layers stay on the old objective."""
    pairs = [(p.grad, x.grad) for p, x in zip(base, extra, strict=True) if x.grad is not None]
    if not pairs:
        raise ValueError("Auxiliary path is disconnected")
    left = torch.cat([a.flatten() for a, _ in pairs])
    right = torch.cat([b.flatten() for _, b in pairs])
    main = float(left.norm())
    aux = float(right.norm())
    if not np.isfinite([main, aux]).all() or aux <= 0 or main <= 0:
        raise ArithmeticError("Missing or invalid shared gradients")
    factor = share * main / aux
    for a, b in pairs:
        a.add_(b, alpha=factor)

    return dict(main=main, auxiliary=aux, multiplier=factor, applied=aux*factor,
                cosine=float(F.cosine_similarity(left, right, dim=0)))
