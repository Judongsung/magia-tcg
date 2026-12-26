"""Outcome labels never enter the actor. Only the actually chosen move gets auxiliary gradients."""
from dataclasses import dataclass

import numpy as np
import torch

from parity import gpu

UNIT_WIDTH = 32
RESULTS = 4


@dataclass(frozen=True)
class Weights:
    pair: float = 1.
    kl: float = 1.
    reply: float = .1
    state: float = .1


def initialize(actor, schema, rng):
    action = actor.policy[2].shape[1]
    context = actor.policy[0].shape[1]
    unit = actor.encoder[0].shape[1]
    width = action + context + unit * actor.shared
    outputs = RESULTS + sum(len(schema[k]) for k in ("replies", "events", "resources"))

    def matrix(n, m):
        return (rng.standard_normal((n, m)) * (.1 / n ** .5)).astype(np.float32)

    return [matrix(width, outputs), np.zeros(outputs, np.float32), matrix(width, UNIT_WIDTH),
            matrix(unit, UNIT_WIDTH), matrix(UNIT_WIDTH, len(schema["units"]))]


def future_predictions(policy_output, chosen, params):
    _, z, h, context, zones = policy_output
    action = (z * chosen[:, :, None]).sum(dim=1)
    inputs = torch.cat((gpu.normalize(action), gpu.normalize(context), gpu.normalize(zones)), dim=1)
    forecast, bias, action_map, unit_map, unit_out = params
    joint = torch.relu((inputs @ action_map)[:, None, :] + gpu.normalize(h) @ unit_map)

    return inputs @ forecast + bias, joint @ unit_out


def cross_entropy(logits, target):
    return -(torch.log_softmax(logits, dim=-1) * target).sum(dim=-1)


def objective(output, mask, batch, params, temperature, weights, mass_total, pair_total):
    reference, chosen, result, reply, events, resources, units, unit_mass, mass, pairs = batch
    logits = output[0]
    forecast, changes = future_predictions(output, chosen, params)
    widths = [x.shape[1] for x in (result, reply, events, resources)]
    end, first, flags, next_state = forecast.split(widths, dim=1)
    reached = result[:, 0]
    # A terminal record has exactly one supervised target: its outcome.
    result_loss = cross_entropy(end, result)
    first_loss = cross_entropy(first, reply)
    event_error = (flags.sigmoid() - events).square().mean(dim=1) * reached
    state_error = (next_state - resources).square().mean(dim=1) * reached
    unit_error = ((changes - units).square().mean(dim=2) * unit_mass).sum(dim=1)
    old = torch.log_softmax(reference / temperature + mask, dim=1)
    new = torch.log_softmax(logits / temperature + mask, dim=1)
    kl = (old.exp() * (old - new)).sum(dim=1)
    terms = (weights.kl * kl + weights.reply * (first_loss + event_error)
             + weights.state * (result_loss + state_error + unit_error))
    loss = (terms * mass).sum() / mass_total
    if pairs is not None:
        direction, strength = pairs
        margin = direction @ logits.reshape(-1, 1)
        wins = torch.cat((margin, margin * 0), dim=1)
        ranking = -torch.log_softmax(wins, dim=1)[:, 0]
        loss = loss + weights.pair * (strength * ranking).sum() / pair_total

    diagnostics = [kl, result_loss, first_loss, event_error, state_error, unit_error]
    return loss, torch.stack(diagnostics, dim=1).detach(), first.detach()


def metrics(rows, scores, first, errors, totals):
    """Aggregate in turn units. Report missing labels separately instead of counting them as hits."""
    for r, logits, reply, losses in zip(rows, scores, first, errors, strict=True):
        mass, t = r["mass"], r["target"]
        totals["turns"] += mass
        totals["decisions"] += 1
        totals["changed"] += int(logits[:len(r["scores"])].argmax() != np.argmax(r["scores"]))
        totals["truncated"] += int(r["sampled"])
        for k, value in zip(("kl", "resultCE", "replyCE", "eventMSE", "stateMSE", "unitMSE"), losses, strict=True):
            totals[k] += mass * float(value)
        if t["terminal"] is None:
            totals["reached"] += mass
            if "first" in t:
                totals["replies"] += mass
                totals["firstCorrect"] += mass * (reply.argmax() == t["first"])
            if t["units"]:
                totals["withUnits"] += mass
        for a, b, vote in r["pairs"]:
            difference = float(logits[b] - logits[a]) * np.sign(vote)
            totals["pairs"] += 1
            totals["preferred"] += int(difference > 0)
            totals["pairLoss"] += float(np.logaddexp(0., -difference))


def summarize(totals):
    report = {k: int(round(totals[k])) for k in ("decisions", "truncated", "changed", "pairs", "preferred", "turns")}
    denominators = dict(kl="turns", resultCE="turns", replyCE="replies", firstCorrect="replies",
                        eventMSE="reached", stateMSE="reached", unitMSE="withUnits", pairLoss="pairs")
    for field, count in denominators.items():
        report[field] = float(totals[field] / totals[count]) if totals[count] else None

    return report
