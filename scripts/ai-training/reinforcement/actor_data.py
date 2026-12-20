"""Reconstruct one audited on-policy generation, keeping E9 as the fixed reference."""

import json
from contextlib import nullcontext
from dataclasses import dataclass

import numpy as np
import torch

from advantage import GAE_LAMBDA, advantages
from parity import TOLERANCE, FrozenPolicy, checked_policy, gpu, output_errors, policy_layers
from value import metrics
from value_data import TRAIN, SAMPLE, targets
from network import forward, sigmoid
from optimizer import checksum as sha

PHASE = "ppo-actor"
SELF, FROZEN, BEAM, PRIOR = "self", "frozen", "beam", "prior"


@dataclass
class Decision:
    inputs: np.ndarray
    offsets: np.ndarray
    scores: list
    reference: np.ndarray
    selected: int
    log_probability: float


def validate_game(manifest, index, match, rows):
    fixture = manifest["fixtures"][index // 2]
    opponent = fixture["opponent"]
    trial = match["trial"]
    if (match["matchId"] != index + 1 or match["startingPlayer"] != index % 2 or
            match["seed"] != fixture["seed"] or trial["phase"] != PHASE or trial["variant"] != SAMPLE or
            match["deckIds"] != [manifest["roster"][fixture[k]]["id"] for k in ("a", "b")] or
            not trial["directPolicy"] or trial["owner"] != fixture.get("owner", 0) or
            trial["directOpponent"] != (opponent != BEAM) or
            opponent not in (SELF, FROZEN, BEAM, PRIOR) or match.get("error") or not match["result"]):
        raise ValueError(f"Unexpected PPO fixture {index + 1}")
    last = 0
    for row in rows:
        n = len(row["scores"])
        if (row["step"] <= last or row["step"] > match["actionCount"] or
                (opponent != SELF and row["owner"] != trial["owner"]) or
                n < 2 or n != len(row["groups"]) or not 0 <= row["selected"] < n):
            raise ValueError("Unexpected PPO decision")
        last = row["step"]


def diagnostics(games):
    result = {}
    for key in ["all", *sorted({g[0] for g in games})]:
        group = [g for g in games if key == "all" or g[0] == key]
        data = [np.concatenate(column) for column in zip(*(g[1:] for g in group), strict=True)]
        outcomes, weights, logits, entropy, normalized = data
        if not len(outcomes):
            continue
        result[key] = dict(metrics(outcomes, weights, logits), games=len(group),
                           entropy=float(np.average(entropy, weights=weights)),
                           normalizedEntropy=float(np.average(normalized, weights=weights)))

    return result


def check_encoder(policy, fixed):
    if (any(policy[k] != fixed[k] for k in ("columns", "featureVersion", "mean", "inverseStd", "clip"))
            or policy["context"]["entities"] != fixed["context"]["entities"]):
        raise ValueError("E9 encoder and normalization must stay frozen")


def encode_batch(actor, reference, batch, *, cached=None):
    logits, context, zones, x, offsets = actor.encode(batch) if cached is None else cached
    ref = logits
    if reference is not actor.policy:
        counts = np.array([len(r["scores"]) for r in batch])
        valid = np.arange(logits.shape[1]) < counts[:, None]
        mean = torch.from_numpy((valid / counts[:, None]).astype(np.float32)[:, :, None]).to(actor.device)
        ref, _, context = gpu.action_scores(reference, x, mean, offsets)
    # Use E9's pooled state even when the behavior policy has changed.
    features = np.column_stack((context.cpu().numpy(), zones.cpu().numpy()))

    return logits.cpu().numpy(), features, x, offsets, ref


def collect(folder, critic, device, gae_lambda=GAE_LAMBDA, *, memory=None):
    manifest, complete, policy = checked_policy(folder) if memory is None else memory.checked(folder)
    audit = json.loads((folder / "audit.json").read_bytes())
    report = json.loads((critic / "report.json").read_bytes())
    model = critic / "critic.npz"
    temperature = manifest["temperature"]
    reference_hash = manifest.get("reference", manifest["policy"])
    if (manifest["phase"] != PHASE or report["actor"] != reference_hash or
            report["critic"] != sha(model) or not report["passed"] or temperature != report["temperature"] or
            audit["sha256"] != complete["sha256"] or audit["schedule"] != sha(folder / "schedule.json") or
            complete["matches"] != 2 * len(manifest["fixtures"])):
        raise ValueError("PPO policy, schedule, trajectory or value checkpoint mismatch")
    seen = set(manifest["excluded"])
    for game in manifest["fixtures"]:
        if game["split"] != TRAIN or game["seed"] in seen:
            raise ValueError("Non-training or reused PPO seed")
        seen.add(game["seed"])

    actor = FrozenPolicy(policy, device) if memory is None else memory.actor
    reference = actor.policy
    if "reference" in manifest:
        path = folder / "reference.json"
        if sha(path) != reference_hash or sha(folder / "prior.json") != manifest["prior"]:
            raise ValueError("Frozen reference or prior opponent changed")
        fixed = json.loads(path.read_bytes())
        check_encoder(policy, fixed)
        reference = policy_layers(fixed, device)
    saved = np.load(model)
    weights = [saved[key] for key in ("w1", "b1", "w2", "b2")]
    decisions, estimates, errors, signals, games = [], [], [], [], []
    matches = 0
    source = (folder / "games.jsonl").open(encoding="utf-8") if memory is None else nullcontext(memory.records)
    with source as stream:
        for i, game in enumerate(map(json.loads, stream) if memory is None else stream):
            match, rows = game["match"], game["decisions"]
            validate_game(manifest, i, match, rows)
            matches += 1
            predictions = []
            for start in range(0, len(rows), gpu.MICRO_BATCH):
                batch = rows[start:start + gpu.MICRO_BATCH]
                cached = memory.encode(match["matchId"], batch) if memory is not None else None
                logits, features, x, offsets, ref = encode_batch(actor, reference, batch, cached=cached)
                errors.extend(output_errors(batch, logits, temperature))
                features = (features - saved["mean"]) * saved["inverse"]
                x, offsets, ref = (t.cpu().numpy() for t in (x, offsets, ref))
                features = np.clip(features, -saved["clip"], saved["clip"])
                predictions.extend(forward(weights, features)[1])
                for j, row in enumerate(batch):
                    n = len(row["scores"])
                    decisions.append(Decision(x[j, :n].copy(), offsets[j, :n].copy(), row["scores"], ref[j, :n].copy(),
                                              row["selected"], row["oldLogProbability"]))
            logits = np.asarray(predictions, np.float64)
            entropy = np.array([r["entropy"] for r in rows])
            normalized = entropy / np.log([len(r["scores"]) for r in rows])
            games.append((manifest["fixtures"][i // 2]["opponent"], *targets(rows, match["result"]["winner"]),
                          logits, entropy, normalized))
            values = 2 * sigmoid(np.asarray(predictions, np.float32)) - 1
            estimates.extend(values)
            signals.extend(advantages(rows, match["result"]["winner"], values, gae_lambda))
            if matches % 32 == 0:
                print("Checked frozen policy", matches, flush=True)

    if memory is not None and memory.pending:
        raise ValueError("Unused inference inputs remain after collection")
    if (matches != complete["matches"] or len(decisions) != audit["summary"]["count"] or
            not decisions or not np.all(np.asarray(errors) < TOLERANCE)):
        raise ValueError("Incomplete or inconsistent collection")
    delta = np.asarray(signals, np.float32)
    if not np.isfinite(delta).all() or delta.std() < 1e-8:
        raise ValueError("Invalid advantages")
    normalized = (delta-delta.mean()) / delta.std()
    outcomes = np.concatenate([game[1] for game in games])
    terminal_advantage = outcomes - np.asarray(estimates)
    disagreement = dict(raw=int(np.count_nonzero(np.sign(delta) != np.sign(terminal_advantage))),
                        normalizedVsOutcome=int(np.count_nonzero(np.sign(normalized) != np.sign(outcomes))))
    evidence = dict(actor=manifest["policy"], reference=reference_hash, critic=report["critic"], games=matches, decisions=len(decisions),
                    signDisagreement=disagreement,
                    generation=manifest.get("generation", 1), diagnostics=diagnostics(games),
                    schedule=audit["schedule"], trajectories=complete["sha256"], temperature=temperature,
                    maxError=np.max(errors, axis=0).tolist(), meanValue=float(np.mean(estimates)),
                    meanAdvantage=float(delta.mean()), stdAdvantage=float(delta.std()))

    return policy, [p.cpu().numpy().copy() for p in actor.policy], decisions, normalized, evidence
