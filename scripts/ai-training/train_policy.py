"""Imitate a logged decision by scoring its legal candidates together."""

import argparse
import hashlib
import json
import tempfile
import time
from contextlib import nullcontext
from dataclasses import dataclass
from pathlib import Path

# train configures single-threaded BLAS before importing NumPy.
from train import OUTPUT_ROOT, REPORT, export_model, save_json
import auxiliary
import immediate_loss
import imitation_sampling
import consequence_training
import card_encoder
import entity_encoder
import policy_attention
import policy_transfer
from policy_trial import BEST, FIRST, Trial

import numpy as np

from network import Adam, L2, ModelSpec, PATIENCE, SEED, initialize
from pooling import INDEPENDENT, MEAN, POOLING, add_context, context_export, gradients, predict
from samples import CLIP, TEST, TRAIN, VALIDATION, column_scaler

ORIGINAL_VERSION = 1
STATIC_VERSION = 2
DYNAMIC_VERSION = 3
AURA_VERSION = 4
TURN_DAMAGE_VERSION = 5
MANA_VERSION = 6
TARGET_BRANCH_VERSION = 7
ENTRY_VERSION = 8
OUTCOME_VERSION = 9
COUNT_VERSION = 10
POLICY_VERSION = COUNT_VERSION
CONTEXT_VERSIONS = (DYNAMIC_VERSION, AURA_VERSION, TURN_DAMAGE_VERSION, MANA_VERSION, TARGET_BRANCH_VERSION,
                    ENTRY_VERSION, OUTCOME_VERSION, COUNT_VERSION)
POLICY = ModelSpec("policy", (32, 16), 0.002)
WIDTHS = (32, 64, 128)
EPOCHS = 10
BATCH_DECISIONS = 512
HUMAN_SHARE = 0.10
ADAMW_DECAY = 0.01
TRAINING_HEAD = "transition-head.npy"


@dataclass
class Decisions:
    x: np.ndarray
    counts: np.ndarray
    selected: np.ndarray
    starts: np.ndarray
    weights: np.ndarray
    groups: np.ndarray | None = None
    defeats: dict | None = None


def load(folder, manifest, split, seen, games, report, *, mapped=False):
    summary = manifest["splits"][split]
    width = len(manifest["columns"])
    binary = folder / (split + ".bin")
    index = folder / (split + ".jsonl")
    if binary.stat().st_size != width * summary["candidates"]:
        raise ValueError(f"{binary}: incomplete candidate data")
    raw = np.memmap(binary, dtype=np.int8, mode="r") if mapped else np.fromfile(binary, dtype=np.int8)
    x = raw.reshape(-1, width)
    seeds = set()
    counts, selected, weights, groups = [], [], [], []
    defeats = {} if manifest.get("immediateLosses") and split == TRAIN else None
    with index.open(encoding="utf-8") as stream:
        for line in stream:
            row = json.loads(line)
            if row["seed"] in seen or row["hash"] in games or not row["labels"]:
                raise ValueError(f"{index}: shared seed, duplicate or empty game")
            seeds.add(row["seed"])
            games.add(row["hash"])
            if defeats is not None:
                immediate_loss.collect_labels(row, len(counts), defeats)
            for size, target, *metadata in row["labels"]:
                if not isinstance(size, int) or not isinstance(target, int) or size < 2 or not 0 <= target < size:
                    raise ValueError(f"{index}: invalid action group")
                counts.append(size)
                selected.append(target)
                weights.append(1 / len(row["labels"]))
                if len(metadata) >= 4:
                    ids = metadata[3]
                    if len(ids) != size or any(not isinstance(g, int) or not 0 <= g < size for g in ids):
                        raise ValueError(f"{index}: invalid source group")
                    groups.extend(ids)

    if len(counts) != summary["decisions"] or sum(counts) != len(x) or not np.isclose(sum(weights), summary["games"]):
        raise ValueError(f"{index}: inconsistent labels and candidates")
    seen.update(seeds)
    counts = np.asarray(counts, dtype=np.int64)
    weights = np.asarray(weights, dtype=np.float32) * (len(counts) / summary["games"])
    with binary.open("rb") as candidates, index.open("rb") as labels:
        report["dataHashes"][split] = {
            "candidates": hashlib.file_digest(candidates, "sha256").hexdigest(),
            "labels": hashlib.file_digest(labels, "sha256").hexdigest(),
        }
    if groups and len(groups) != len(x):
        raise ValueError("Incomplete source groups")
    return Decisions(x, counts, np.asarray(selected), np.cumsum(counts) - counts, weights,
                     np.array(groups, dtype=np.int32) if groups else None, defeats)


def ranges(counts):
    return np.cumsum(counts) - counts


def batch_data(data, batch, scaler, include_groups=False):
    counts = data.counts[batch]
    starts = ranges(counts)
    indices = np.arange(counts.sum()) + np.repeat(data.starts[batch] - starts, counts)
    x = data.x[indices].astype(np.float32)
    mean, inverse = scaler
    x -= mean
    x *= inverse
    np.clip(x, -CLIP, CLIP, out=x)
    items = x, counts, starts, data.selected[batch] + starts
    if include_groups:
        return (*items, data.groups[indices] if data.groups is not None else None)
    return items


def grouped_loss(logits, counts, starts, correct):
    """One softmax per decision, regardless of the number of legal moves."""
    best = np.maximum.reduceat(logits, starts)
    centered = logits - np.repeat(best, counts)
    exp = np.exp(centered)
    totals = np.add.reduceat(exp, starts)
    losses = np.log(totals) - centered[correct]
    delta = exp / np.repeat(totals, counts)
    delta[correct] -= 1
    return losses, delta


def first_maximum(x, logits, counts, starts):
    """Resolve duplicate input rows in engine order as single-candidate inference does."""
    indices = np.arange(len(logits))
    maxima = np.repeat(np.maximum.reduceat(logits, starts), counts)
    winners = np.minimum.reduceat(np.where(logits == maxima, indices, len(logits)), starts)
    # BLAS may round identical rows differently across vectorized and remainder blocks.
    equal_input = np.all(x == x[np.repeat(winners, counts)], axis=1)
    return np.minimum.reduceat(np.where(equal_input, indices, len(logits)), starts)


def project_batch(cards, data, batch, *, evaluating=False, extra=None):
    if isinstance(cards, entity_encoder.Encoder):
        return cards.project_policy(data, batch, evaluating=evaluating, extra=extra)
    if not cards:
        return None, None, None
    offsets, back = cards.project(data, batch, evaluating=evaluating)
    return offsets, back, None


def evaluate(params, data, scaler, method=INDEPENDENT, cards=None):
    indices = np.arange(len(data.counts))
    losses, hits = [], []
    for pos in range(0, len(indices), BATCH_DECISIONS):
        batch = indices[pos:pos + BATCH_DECISIONS]
        x, counts, starts, correct, groups = batch_data(data, batch, scaler, True)
        offsets, _, mixer = project_batch(cards, data, batch, evaluating=True)
        _, logits = predict(params, x, counts, starts, groups, method, offsets, mixer)
        loss, _ = grouped_loss(logits, counts, starts, correct)
        features = x if offsets is None else np.column_stack((x, offsets))
        hits.append(first_maximum(features, logits, counts, starts) == correct)
        losses.append(loss)
    matches = np.concatenate(hits)
    return {
        "loss": float(np.average(np.concatenate(losses), weights=data.weights)),
        "agreement": float(np.average(matches, weights=data.weights)),
        "uniform": float(np.average(1 / data.counts, weights=data.weights)),
        "correct": int(matches.sum()), "decisions": len(matches),
    }


def load_human(folder, base, share, seen, games, report, *, mapped=False):
    manifest = json.loads((folder / "manifest.json").read_text(encoding="utf-8"))
    if not 0 < share < 1 or not manifest["splits"][TRAIN]["games"]:
        raise ValueError("Human mixing requires training games and a share strictly between zero and one")
    if any(manifest[k] != base[k] for k in ("version", "columns", "limit")):
        raise ValueError("Incompatible human policy dataset")
    info = {"dataset": str(folder), "share": share, "train": manifest["splits"][TRAIN], "dataHashes": {}}
    data = load(folder, manifest, TRAIN, seen, games, info, mapped=mapped)
    if data.groups is None:
        raise ValueError("Missing human source groups")
    report["human"] = info

    return data


def human_batches(data, share, seed, steps):
    """Keep the teacher's shuffle, step count and normalization unchanged."""
    rng = np.random.default_rng(seed + 3)
    while True:
        order = rng.permutation(len(data.counts))
        if len(order) < steps:
            order = np.resize(order, steps)
        for indices in np.array_split(order, steps):
            yield data, indices, share


def imitation_batch(training, batch, scaler, human=None):
    x, counts, starts, correct, groups = batch_data(training, batch, scaler, True)
    weights = training.weights[batch] / len(batch)
    if human is not None:
        data, indices, share = human
        hx, hc, hs, targets, hg = batch_data(data, indices, scaler, True)
        starts = np.r_[starts, hs + len(x)]
        correct = np.r_[correct, targets + len(x)]
        x, counts, groups = np.vstack((x, hx)), np.r_[counts, hc], np.r_[groups, hg]
        weights = np.r_[weights * (1 - share), data.weights[indices] * (share / len(indices))]

    return x, counts, starts, correct, groups, weights


def train_policy(folder, parent=OUTPUT_ROOT, epochs=EPOCHS, width=POLICY.hidden[0], method=INDEPENDENT, seed=SEED,
                 auxiliary_mode=None, card_method=None, human_folder=None, human_share=HUMAN_SHARE, save_head=False,
                 entity_folder=None, entity_method=None, checkpoints=(), rate=POLICY.rate, adamw=None, cosine=False,
                 batch_size=BATCH_DECISIONS, action_attention=None, entity_width=entity_encoder.WIDTH, directml=False,
                 consequence_folder=None, consequence_mode=None, paired=False, micro_batch=None, e12=False, initial_policy=None,
                 imitation_plan=None, imitation_mode=None):
    if imitation_mode and not imitation_plan:
        raise ValueError("--imitation-mode requires --imitation-plan")
    if initial_policy and (not e12 or paired or method != MEAN or action_attention):
        raise ValueError("E11-D transfer requires --e12 --pool mean without paired or action attention")
    if e12 and not entity_folder:
        raise ValueError("E12 requires an object dataset")
    if paired and (not directml or human_folder or not entity_folder):
        raise ValueError("Paired training requires DirectML, E11 entities and teacher-only decisions")
    if micro_batch is not None and (not directml or type(micro_batch) is not int or micro_batch < 1):
        raise ValueError("A positive microbatch size requires DirectML")
    if consequence_mode is not None or consequence_folder is not None:
        if (not directml or auxiliary_mode != auxiliary.TURN
                or not consequence_folder or consequence_mode not in consequence_training.MODES):
            raise ValueError("Consequences require a mode, labels, DirectML and turn supervision")
    if directml:
        if entity_method != entity_encoder.ATTENTION or method != MEAN or action_attention is not None:
            raise ValueError("DirectML requires entity attention with mean pooling and no action attention")
        import directml_policy
        device, adapter = directml_policy.open_device()
        print("DirectML training:", adapter, flush=True)
    if entity_width != entity_encoder.WIDTH and entity_method is None:
        raise ValueError("Entity width requires an entity encoder")
    if action_attention is not None and (action_attention not in policy_attention.METHODS or entity_method != entity_encoder.ATTENTION):
        raise ValueError("Action attention needs an attention entity encoder")
    started = time.perf_counter()
    if type(batch_size) is not int or batch_size < 1:
        raise ValueError("Batch size must be a positive number of decisions")
    if any(type(n) is not int or not 1 <= n <= epochs for n in checkpoints):
        raise ValueError("Checkpoint epochs must be between 1 and the epoch limit")
    manifest = json.loads((folder / "manifest.json").read_text(encoding="utf-8"))
    if manifest["version"] not in (ORIGINAL_VERSION, STATIC_VERSION, *CONTEXT_VERSIONS) or epochs < 1 or len(set(manifest["columns"])) != len(manifest["columns"]):
        raise ValueError("Invalid policy schema or epoch count")
    if width not in WIDTHS:
        raise ValueError("Invalid policy width")
    spec = ModelSpec(POLICY.name, (width, width // 2), rate)

    parent.mkdir(parents=True, exist_ok=True)
    out = Path(tempfile.mkdtemp(prefix="policy-", dir=parent))
    print("Policy directory:", out, flush=True)
    report = {"dataset": str(folder), "splits": manifest["splits"], "dataHashes": {}, "seed": seed,
              "rate": spec.rate, "batch": batch_size, "hidden": spec.hidden, "validation": [],
              "maxEpochs": epochs, "featureVersion": manifest["version"], "pooling": method}
    if directml:
        micro_batch = micro_batch or directml_policy.MICRO_BATCH
        report["directml"] = {"adapter": adapter, "microBatch": micro_batch, "paired": paired}
    seen, games = set(), set()
    training = load(folder, manifest, TRAIN, seen, games, report, mapped=directml)
    if training.defeats is not None:
        if not training.defeats or not directml:
            raise ValueError("Immediate defeat training requires labeled DirectML batches")
        report["immediateLosses"] = dict(decisions=len(training.defeats), weight=immediate_loss.WEIGHT,
                                         conflicts=sum(r[2] for r in training.defeats.values()))
    validation = load(folder, manifest, VALIDATION, seen, games, report)
    if method != INDEPENDENT and (manifest["version"] not in CONTEXT_VERSIONS or training.groups is None or validation.groups is None):
        raise ValueError("Context models require a dataset with source groups")
    scaler = column_scaler(training.x, np.repeat(training.weights / training.counts, training.counts))
    rng = np.random.default_rng(seed)
    params = initialize(training.x.shape[1], spec, rng)
    add_context(params, method, seed + 1)
    steps = (len(training.counts) + batch_size - 1) // batch_size
    cosine_steps = steps * epochs if cosine else None
    decay = L2 if adamw is None else 0.
    report["optimizer"] = dict(name="Adam" if adamw is None else "AdamW", weightDecay=adamw,
                               policyL2=decay, cosineSteps=cosine_steps)

    def make_optimizer(weights):
        return Adam(weights, spec.rate, weight_decay=adamw if adamw is not None else 0., cosine_steps=cosine_steps)

    human = human_data = None
    if human_folder is not None:
        if card_method is not None or training.groups is None:
            raise ValueError("Human recordings require grouped candidates without card side tables")
        human_data = load_human(human_folder, manifest, human_share, seen, games, report, mapped=directml)
        human = human_batches(human_data, human_share, seed, steps)

    with tempfile.TemporaryFile(dir=out) if directml else nullcontext() as stream:
        cards = None
        if entity_folder is not None or entity_method is not None:
            if not entity_folder or not entity_method or card_method or method == INDEPENDENT:
                raise ValueError("Specify an entity table and method with a context policy, without --cards")
            meta = json.loads((entity_folder / "manifest.json").read_text(encoding="utf-8"))
            if Path(meta["dataset"]).resolve() != folder.resolve() or (
                    human_folder and (not meta.get("human") or Path(meta["human"]).resolve() != human_folder.resolve())):
                raise ValueError("Entity dataset mismatch")
            cards = entity_encoder.Encoder(entity_folder, training, spec.hidden[0], seed, entity_method, human_data,
                                           action_attention, entity_width, stream=stream, e12=e12)
            if initial_policy:
                scaler = policy_transfer.transfer(initial_policy, manifest, params, cards, report)
            cards.load(VALIDATION, validation)
            report["entities"] = dict(folder=str(entity_folder), method=entity_method, width=cards.width, heads=cards.heads,
                                      edgeTypes=cards.types, e12=e12)
            if stream is not None:
                report["entities"]["cacheBytes"] = stream.tell()
            if cards.definitions:
                report["entities"]["definitions"] = dict(sha256=cards.definitions.digest, columns=cards.definitions.shape[0],
                                                          records=len(cards.definitions.table["records"]))
            if action_attention:
                report["entities"]["actionAttention"] = action_attention
        if card_method is not None:
            if method == INDEPENDENT or card_method not in card_encoder.METHODS:
                raise ValueError("Selected cards require a context policy")
            if not manifest.get("roles"):
                raise ValueError("Collect selected card inputs before training a card model")
            cards = card_encoder.Encoder(folder, manifest["roles"], training, spec.hidden[0], seed, card_method)
            cards.load(VALIDATION, validation)
            report["cardMethod"] = card_method
        head = None
        if auxiliary_mode is not None:
            if auxiliary_mode not in auxiliary.MODES or method == INDEPENDENT or "transitions" not in manifest:
                raise ValueError("Auxiliary training requires a context policy and transition labels")
            schema = manifest["transitions"]
            changes = auxiliary.load_transitions(folder, TRAIN, schema, training, auxiliary_mode, seed)
            head = np.zeros((spec.hidden[-1], changes.targets.shape[-1]), dtype=np.float32)
            report["auxiliary"] = dict(mode=auxiliary_mode, weight=auxiliary.WEIGHT, schema=schema,
                                       decisions=int(np.count_nonzero(changes.counts)), labels=int(changes.counts.sum()))
        forecast = None
        if consequence_mode:
            token_counts = cards.tables[id(training)].token_counts
            forecast = consequence_training.Forecast(consequence_folder, folder, entity_folder, consequence_mode,
                                                     changes, token_counts, spec.hidden[-1], cards.width, seed)
            report["consequences"] = forecast.info
        # Freeze normalization and all auxiliary tables before changing the training measure.
        remap = None
        if imitation_plan is not None:
            remap, training.weights, report["imitation"] = imitation_sampling.load_plan(
                imitation_plan, report["dataHashes"][TRAIN], training.weights, imitation_mode or imitation_sampling.SAMPLED)
        primary = Trial(params, cards, head, forecast, make_optimizer, report, out)
        trials = [primary, primary.literal_variant(make_optimizer)] if paired else [primary]
        active = list(trials)
        failures = []

        def fail(trial, error, epoch):
            if not paired:
                raise error
            message = f"{trial.report['variant']} epoch {epoch}: {error}"
            failures.append(message)
            print(message, flush=True)
            trial.report.update(error=str(error), failedEpoch=epoch)
            save_json(trial.out / REPORT, trial.report)
            trial.cards.release_device()
            active.remove(trial)

        for epoch in range(1, epochs + 1):
            order = rng.permutation(len(training.counts))
            if remap is not None:
                order = remap[order]
            for pos in range(0, len(order), batch_size):
                batch = order[pos:pos + batch_size]
                extra = next(human) if human is not None else None
                inputs = imitation_batch(training, batch, scaler, extra)
                x, counts, starts, correct, groups, weights = inputs
                if directml:
                    sample = changes.batch(batch, starts[:len(batch)]) if auxiliary_mode is not None else None
                    updates = directml_policy.model_gradients(
                        device, [trial.model() for trial in active], cards.batch_items(training, batch, extra),
                        inputs, sample, training.weights[batch], batch, training.defeats, micro_batch,
                        isolate_failures=paired)
                    for trial, grads in zip(active.copy(), updates, strict=True):
                        try:
                            if grads is None:
                                raise FloatingPointError("Non-finite DirectML gradient")
                            trial.update(grads, decay)
                        except FloatingPointError as error:
                            fail(trial, error, epoch)
                    if not active:
                        break
                    continue
                offsets, backward, mixer = project_batch(cards, training, batch, extra=extra)
                activations, logits = predict(params, x, counts, starts, groups, method, offsets, mixer)
                _, delta = grouped_loss(logits, counts, starts, correct)
                delta *= np.repeat(weights, counts)
                hidden_delta = None
                if auxiliary_mode is not None:
                    # Only teacher positions have simulated transition labels.
                    sample = changes.batch(batch, starts[:len(batch)])
                    _, upstream, dw = auxiliary.auxiliary_loss(activations[2], head, sample, training.weights[batch])
                    hidden_delta = auxiliary.WEIGHT * upstream
                    primary.head_optimizer.update([head], [auxiliary.WEIGHT * dw])
                dh = np.empty_like(offsets) if cards else None
                primary.optimizer.update(params, gradients(params, activations, delta[:, None], method, decay=decay,
                                                   hidden_delta=hidden_delta, offset_gradient=dh))
                if cards:
                    primary.card_optimizer.update(cards.params, backward(dh))
            for trial in active.copy():
                try:
                    scores = evaluate(trial.params, validation, scaler, method, trial.cards)
                    if trial.validate(scores, epoch, checkpoints, PATIENCE):
                        active.remove(trial)
                        if directml:
                            trial.cards.release_device()
                except FloatingPointError as error:
                    fail(trial, error, epoch)
            if not active:
                break

        if directml:
            for trial in active:
                trial.cards.release_device()
        if cards:
            cards.release()

    completed = [trial for trial in trials if "error" not in trial.report]
    if not completed:
        raise FloatingPointError(", ".join(failures))
    # Training-only outcome tables are shared by both variants. Release them before test scoring.
    for trial in trials:
        trial.forecast = None
    if auxiliary_mode is not None:
        del changes
    del training, validation, forecast
    test = load(folder, manifest, TEST, seen, games, report)
    if cards:
        cards.load(TEST, test)
    targets = None
    if auxiliary_mode is not None:
        eval_mode = auxiliary.TURN if auxiliary_mode == auxiliary.TURN else auxiliary.IMMEDIATE
        targets = auxiliary.load_transitions(folder, TEST, manifest["transitions"], test, eval_mode, seed)
    if card_method:
        for split, hashes in report["dataHashes"].items():
            hashes["cards"] = hashlib.sha256((folder / (split + ".cards.jsonl")).read_bytes()).hexdigest()
    if entity_method:
        tables = [*report["dataHashes"], *([entity_encoder.HUMAN] if human_folder else [])]
        report["entities"]["hashes"] = {}
        for key in tables:
            with (entity_folder / (key + ".jsonl")).open("rb") as stream:
                report["entities"]["hashes"][key] = hashlib.file_digest(stream, "sha256").hexdigest()
    schema = {"featureVersion": manifest["version"], "columns": manifest["columns"]}
    for trial in completed:
        trial.report["dataHashes"] = report["dataHashes"]
        if entity_method:
            trial.report["entities"]["hashes"] = report["entities"]["hashes"]
        export_trial(trial, test, scaler, method, schema, manifest["splits"][TEST]["missing"], targets,
                     entity_method, save_head, started)
    if failures:
        raise FloatingPointError(", ".join(failures))

    return out


def auxiliary_errors(params, head, data, scaler, method, cards, targets):
    indices = np.arange(len(data.counts))
    zero = np.zeros_like(head)
    error = reference = 0.
    for pos in range(0, len(indices), BATCH_DECISIONS):
        batch = indices[pos:pos + BATCH_DECISIONS]
        x, counts, starts, _, groups = batch_data(data, batch, scaler, True)
        offsets, _, mixer = project_batch(cards, data, batch, evaluating=True)
        cache, _ = predict(params, x, counts, starts, groups, method, offsets, mixer)
        sample = targets.batch(batch, starts)
        weights = data.weights[batch]
        # auxiliary_loss divides by the decision count, including unlabelled rows.
        share = len(batch) / len(indices)
        error += share * auxiliary.auxiliary_loss(cache[2], head, sample, weights)[0]
        reference += share * auxiliary.auxiliary_loss(cache[2], zero, sample, weights)[0]

    return dict(testError=error, zeroPredictionError=reference)


def export_trial(trial, test, scaler, method, schema, missing, targets, entity_method, save_head, started):
    out, report, cards = trial.out, trial.report, trial.cards
    snapshots, card_snapshots = trial.snapshots, trial.card_snapshots
    best_head = trial.best_head
    if cards:
        cards.params = card_snapshots[BEST]
    if targets is not None:
        # Compare all auxiliary models to true, unshuffled labels. Export only the policy.
        if save_head:
            np.save(out / TRAINING_HEAD, best_head, allow_pickle=False)
        report["auxiliary"].update(auxiliary_errors(snapshots[BEST], best_head, test, scaler, method, cards, targets))
    report["models"] = {}
    for name, values in snapshots.items():
        if cards:
            cards.params = card_snapshots[name]
        scores = evaluate(values, test, scaler, method, cards)
        scores["includingMisses"] = scores["correct"] / (scores["decisions"] + missing)
        dense, context = context_export(values, method)
        if cards:
            context["entities" if entity_method else "cards"] = cards.export()
        digest = export_model(out / (name + ".json"), schema, scaler, dense, None, output_activation="linear", context=context)
        report["models"][name] = {"test": scores, "sha256": digest}
        print(f"{report.get('variant', '')} {name}".lstrip(), scores, flush=True)
    report["elapsedSeconds"] = time.perf_counter() - started
    save_json(out / REPORT, report)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("dataset", type=Path)
    parser.add_argument("--epochs", type=int, default=EPOCHS)
    parser.add_argument("--batch-size", type=int, default=BATCH_DECISIONS,
                        help="Teacher decisions per update, before mixing in human decisions")
    parser.add_argument("--rate", type=float, default=POLICY.rate)
    parser.add_argument("--adamw", type=float, nargs="?", const=ADAMW_DECAY, metavar="DECAY",
                        help="Replace policy L2 with decoupled weight decay on all matrices")
    parser.add_argument("--cosine", action="store_true", help="Anneal rate to zero across the requested updates")
    parser.add_argument("--checkpoints", type=int, nargs="+", default=(),
                        help="Save selected epochs and defer early stopping through the last one")
    parser.add_argument("--width", type=int, choices=WIDTHS, default=POLICY.hidden[0])
    parser.add_argument("--pool", choices=POOLING, default=INDEPENDENT)
    parser.add_argument("--seed", type=int, default=SEED)
    parser.add_argument("--auxiliary", choices=auxiliary.MODES)
    parser.add_argument("--consequences", type=Path, help="First-decision training labels")
    parser.add_argument("--consequence-mode", choices=consequence_training.MODES)
    parser.add_argument("--save-head", action="store_true", help="Save a separate training-only transition head for continuation")
    parser.add_argument("--cards", choices=card_encoder.METHODS)
    parser.add_argument("--entities", type=Path)
    parser.add_argument("--e12", action="store_true", help="Enable the E12 object encoder")
    parser.add_argument("--initial-policy", type=Path, help="Warm-start E12 from a compatible E11-D policy")
    parser.add_argument("--entity-method", choices=entity_encoder.METHODS)
    parser.add_argument("--entity-width", type=int, choices=entity_encoder.WIDTHS, default=entity_encoder.WIDTH)
    parser.add_argument("--paired", action="store_true", help="Train E11 D and C in parallel on shared DirectML inputs")
    parser.add_argument("--micro-batch", type=int, help="DirectML decisions per model per microbatch")
    parser.add_argument("--directml", action="store_true", help="Train the entity policy with a DirectML GPU")
    parser.add_argument("--action-attention", choices=policy_attention.METHODS)
    parser.add_argument("--human", type=Path, help="Extracted human policy directory (training split only)")
    parser.add_argument("--human-share", type=float, default=HUMAN_SHARE, help="Share of the imitation loss")
    parser.add_argument("--imitation-plan", type=Path, help="Verified archetype and turn-stage training plan")
    parser.add_argument("--imitation-mode", choices=imitation_sampling.MODES, help="Use balanced sampling or weights only")
    args = parser.parse_args()
    if args.save_head and args.auxiliary is None:
        parser.error("--save-head requires --auxiliary")
    if args.human is None and args.human_share != HUMAN_SHARE:
        parser.error("--human-share requires --human")
    train_policy(args.dataset, epochs=args.epochs, width=args.width, method=args.pool, seed=args.seed,
                 auxiliary_mode=args.auxiliary, card_method=args.cards, human_folder=args.human,
                 human_share=args.human_share, save_head=args.save_head,
                 entity_folder=args.entities, entity_method=args.entity_method, checkpoints=args.checkpoints,
                 rate=args.rate, adamw=args.adamw, cosine=args.cosine, batch_size=args.batch_size,
                 action_attention=args.action_attention, entity_width=args.entity_width, directml=args.directml, e12=args.e12,
                 consequence_folder=args.consequences, consequence_mode=args.consequence_mode,
                 paired=args.paired, micro_batch=args.micro_batch, initial_policy=args.initial_policy,
                 imitation_plan=args.imitation_plan, imitation_mode=args.imitation_mode)
