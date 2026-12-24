"""Select an offline correction by validation loss, then evaluate the locked head."""
import json

import numpy as np

from critic_checkpoint import save_critic, load_critic
from optimizer import checksum
from pairs.data import OTHER, KEYS, PROBABILITIES, CHOICE, OUTCOME
from pairs.estimate import conditional_second, evaluate, SWITCH_THRESHOLD, RESAMPLES, BOOTSTRAP_SEED
from pairs.model import (predict_baseline, fit_gap, predict, BASELINE, BASELINE_EPOCHS,
                         EPOCHS, PATIENCE, FOLDS, HEAD, WEIGHT_DECAY)
from samples import CLIP
from value import SEED, BATCH
from value_data import TRAIN, VALIDATION, TEST

MODEL = "pair-gap.npz"
REPORT = "report.json"


def train(meta, states, arms, seeds, split, evidence, output, device, adapter):
    output.mkdir(parents=True)
    probabilities = meta[:, PROBABILITIES]
    choice = meta[:, CHOICE].astype(int)
    outcome = meta[:, OUTCOME].astype(np.float32)
    probability = conditional_second(probabilities)
    observed = choice != OTHER
    train_mask = (split == TRAIN) & observed
    valid_mask = (split == VALIDATION) & observed
    if not all(np.any((split == name) & (choice == arm))
               for name in (TRAIN, VALIDATION, TEST) for arm in (0, 1)):
        raise ValueError("Need both observed choices in each split")
    baseline = predict_baseline(states, outcome, seeds, train_mask, device)
    params, scaler, epoch, history = fit_gap(states, arms, outcome, baseline, choice, probability,
                                             train_mask, valid_mask, device)
    path = output / MODEL
    save_critic(path, params, *scaler, CLIP)
    restored, mean, inverse, clip = load_critic(path)
    if clip != CLIP:
        raise ValueError("Invalid normalization clip")
    for saved, source in zip([*restored, mean, inverse], [*params, *scaler], strict=True):
        np.testing.assert_array_equal(saved, source)
    settings = dict(head=HEAD.name, hidden=HEAD.hidden, rate=HEAD.rate, weightDecay=WEIGHT_DECAY, batch=BATCH,
                    seed=SEED, epochs=EPOCHS, patience=PATIENCE, folds=FOLDS, threshold=SWITCH_THRESHOLD,
                    bootstrapSeed=BOOTSTRAP_SEED, resamples=RESAMPLES, baselineHidden=BASELINE.hidden,
                    baselineEpochs=BASELINE_EPOCHS, baselineRate=BASELINE.rate)
    report = dict(source=evidence, settings=settings, adapter=adapter, bestEpoch=epoch, history=history,
                  stateWidth=states.shape[1], actionWidth=arms.shape[2], model=checksum(path))
    for name in (TRAIN, VALIDATION, TEST):
        ids = np.flatnonzero(split == name)
        gap, error = predict(restored, states, arms, ids, (mean, inverse), device)
        mask = ids[observed[ids]]
        stats = dict(eligible=len(ids), selected=len(mask), selectedGames=len(np.unique(meta[mask, 0])),
                     first=int((choice[ids] == 0).sum()), second=int((choice[ids] == 1).sum()), maxError=error)
        if name != TRAIN:
            stats.update(evaluate(outcome[ids], baseline[ids], choice[ids], probabilities[ids], gap, seeds[ids]))
        report[name] = stats
        np.savez(output / f"{name}.npz", keys=meta[ids, KEYS].astype(int), seed=seeds[ids], choice=choice[ids],
                 probabilities=probabilities[ids], outcome=outcome[ids], baseline=baseline[ids], gap=gap)
    validation, test = report[VALIDATION], report[TEST]
    report["promising"] = bool(validation["loss"] < validation["nullLoss"] and test["loss"] < test["nullLoss"]
                               and test["gain"]["interval"] and test["gain"]["interval"][0] > 0)
    (output / REPORT).write_text(json.dumps(report, indent=2, allow_nan=False), encoding="utf8")

    return report
