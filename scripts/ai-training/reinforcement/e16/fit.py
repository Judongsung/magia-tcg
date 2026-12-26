"""E16 imitation training on a verified view or the original pilot. Save progress only at AdamW boundaries."""
import argparse
from functools import lru_cache
import json
import math
from pathlib import Path
import resource
import time

import numpy as np
import torch
from torch.nn import functional as F

from cache import INDEX, MICRO, save, verify
from model import BLOCKS, WIDTH, Residual, SEED, digest
from store import confirm, labels, layout, read_view, signature

BATCH = 512
RATE = 1e-4
DECAY = .01
CHECKPOINT = "progress.pt"
PERIOD = 10


class Dataset:
    def __init__(self, root, manifest, split):
        blocks = [b for b in manifest["blocks"] if b["split"] == split]
        games = [g for g in manifest["plan"]["games"] if g["split"] == split]
        parts = {key: [] for key in ("regions", "context", "actions", "scores", "labels", "orders")}
        for block in blocks:
            with np.load(root / block["file"], allow_pickle=False) as data:
                for key in parts:
                    parts[key].append(data[key])
        self.orders = np.concatenate(parts.pop("orders"))
        self.regions, self.context, self.actions, self.scores, self.labels = (
            torch.from_numpy(np.concatenate(parts[k])) for k in ("regions", "context", "actions", "scores", "labels"))
        self.counts, self.selected = self.labels[:, 3], self.labels[:, 4]
        self.starts = self.counts.cumsum(0) - self.counts
        self.size = len(self.labels)
        self.games = len(games)
        if (self.counts.min() < 2 or self.selected.min() < 0 or (self.selected >= self.counts).any()
                or self.counts.sum() != len(self.actions) or len(self.actions) != len(self.scores)
                or self.size != len(self.context) or self.size != len(self.regions)):
            raise ValueError("Misaligned candidate cache")
        lengths = [g["decisions"] for g in games]
        keys = np.repeat([[g["seed"], g["starter"]] for g in games], lengths, axis=0)
        if not np.array_equal(keys, self.labels[:, :2].numpy()):
            raise ValueError("Mismatched fixtures")
        self.candidates = len(self.actions)
        self.weight_games(lengths)

    def weight_games(self, lengths):
        # Same per-game weighting as train_policy.load, irrespective of game length.
        self.weights = torch.from_numpy(np.repeat(self.size / self.games / np.array(lengths), lengths).astype("f"))

    def gather(self, ids, counts, owners, local):
        index = self.starts[ids][owners] + local
        return self.regions[ids], self.actions[index], self.context[ids], self.scores[index], owners

    def batch(self, ids):
        counts = self.counts[ids]
        owners = torch.repeat_interleave(torch.arange(len(ids)), counts)
        local = torch.arange(len(owners)) - (counts.cumsum(0) - counts)[owners]
        features = self.gather(ids, counts, owners, local)

        def padded(logits):
            result = logits.new_full((len(ids), int(counts.max())), -torch.inf)
            result[owners, local] = logits
            return result

        return features, padded


class MappedDataset(Dataset):
    """Map only recently visited pairs. Copy whole decisions in the shuffled order."""
    def __init__(self, view, record, split):
        games = record["games"]
        pairs = [(view.parent / name, games[i:i+2])
                 for i, name in zip(range(0, len(games), 2), record["files"], strict=True) if games[i]["split"] == split]
        if not pairs:
            raise ValueError(f"Missing {split} split")
        selected = [g for _, pair in pairs for g in pair]
        self.games = len(selected)
        self.labels = torch.from_numpy(labels(selected))
        self.size = len(self.labels)
        self.counts, self.selected = self.labels[:, 3], self.labels[:, 4]
        self.candidates = int(self.counts.sum())
        self.weight_games([g["decisions"] for g in selected])
        sizes = np.array([sum(g["decisions"] for g in pair) for _, pair in pairs])
        self.pair = np.repeat(np.arange(len(pairs)), sizes)
        self.first = sizes.cumsum() - sizes
        starts = self.counts.numpy().cumsum() - self.counts.numpy()
        self.starts = starts - starts[self.first][self.pair]
        files = [(path, layout(pair)) for path, pair in pairs]

        @lru_cache(maxsize=32)
        def mapped(i):
            path, dtype = files[i]
            return np.memmap(path, dtype=dtype, mode="r", shape=(1,))[0]

        self.mapped = mapped

    def gather(self, ids, counts, owners, local):
        regions = np.empty((len(ids), sum(BLOCKS)), np.float32)
        context = np.empty((len(ids), WIDTH), np.float32)
        actions = np.empty((len(owners), WIDTH), np.float32)
        scores = np.empty(len(owners), np.float32)
        offset = 0
        for j, (index, count) in enumerate(zip(ids.tolist(), counts.tolist(), strict=True)):
            block = self.pair[index]
            data = self.mapped(block)
            row = index - self.first[block]
            start = self.starts[index]
            regions[j] = data["regions"][row]
            context[j] = data["context"][row]
            actions[offset:offset+count] = data["actions"][start:start+count]
            scores[offset:offset+count] = data["scores"][start:start+count]
            offset += count
        return (*map(torch.from_numpy, (regions, actions, context, scores)), owners)


@torch.no_grad()
def evaluate(model, data):
    losses = torch.zeros(2, dtype=torch.float64)
    correct = torch.zeros(2, dtype=torch.int64)
    changed = 0
    for ids in torch.arange(data.size).split(MICRO):
        features, padded = data.batch(ids)
        original, prediction = padded(features[3]), padded(model(*features))
        before, after = original.argmax(1), prediction.argmax(1)
        changed += int((before != after).sum())
        for j, logits in enumerate((original, prediction)):
            losses[j] += (F.cross_entropy(logits, data.selected[ids], reduction="none") * data.weights[ids]).sum()
            correct[j] += (logits.argmax(1) == data.selected[ids]).sum()
    return dict(games=data.games, decisions=data.size, candidates=data.candidates, changed=changed,
                loss=(losses / data.size).tolist(), correct=correct.tolist())


def train_step(model, optimizer, data, batch, step, total, initial_rate=RATE):
    optimizer.zero_grad(set_to_none=True)
    rate = initial_rate * (1 + math.cos(math.pi * step / total)) / 2
    optimizer.param_groups[0]["lr"] = rate
    for ids in batch.split(MICRO):
        features, padded = data.batch(ids)
        losses = F.cross_entropy(padded(model(*features)), data.selected[ids], reduction="none")
        ((losses * data.weights[ids]).sum() / len(batch)).backward()
    if not all(torch.isfinite(p.grad).all() for p in model.parameters()):
        raise FloatingPointError("Non-finite E16 gradient")
    optimizer.step()


def checkpoint(path, key, model, optimizer, order, step, elapsed):
    tmp = path.with_suffix(".tmp")
    torch.save(dict(key=key, model=model.state_dict(), optimizer=optimizer.state_dict(), order=order,
                    step=step, rng=torch.get_rng_state(), elapsed=elapsed), tmp)
    tmp.replace(path)


def restore(path, key, model, optimizer, order):
    saved = torch.load(path, map_location="cpu", weights_only=True)
    if saved["key"] != key or not torch.equal(saved["order"], order):
        raise ValueError("Different cache or batch order")
    model.load_state_dict(saved["model"])
    optimizer.load_state_dict(saved["optimizer"])
    torch.set_rng_state(saved["rng"])
    return saved["step"], saved["elapsed"]


def run(root, output, stop, *, base=None, inputs=None, seed=SEED, batch=BATCH, epochs=1, rate=RATE):
    start = time.perf_counter()
    if root.is_file():
        manifest = read_view(root)
        confirm(manifest, inputs, base)
        policy = manifest["contract"]["policy"]
        training = MappedDataset(root, manifest, "train")
        has_validation = any(g["split"] == "validation" for g in manifest["games"])
        validation = MappedDataset(root, manifest, "validation") if has_validation else None
        binding = signature(manifest)
        del manifest
    else:
        manifest = json.loads((root / INDEX).read_bytes())
        verify(root, manifest)
        policy = manifest["plan"]["policy"]
        training = Dataset(root, manifest, "train")
        validation = Dataset(root, manifest, "validation")
        binding = signature([manifest["plan"], manifest["blocks"]])
    key = dict(policy=policy, view=binding, seed=seed, batch=batch, micro=MICRO, rate=rate, decay=DECAY,
               epochs=epochs, head=digest(Path(__file__).with_name("model.py")), trainer=digest(Path(__file__)))
    torch.manual_seed(seed)
    model = Residual()
    optimizer = torch.optim.AdamW(model.parameters(), lr=rate, weight_decay=DECAY)

    def permutation(epoch):
        return torch.randperm(training.size, generator=torch.Generator().manual_seed(seed + epoch))

    order = permutation(0)
    per_epoch = math.ceil(training.size / batch)
    total = per_epoch * epochs
    output.mkdir(parents=True, exist_ok=True)
    path = output / CHECKPOINT
    final = output / f"epoch-{epochs}.json"
    first, previous = 0, 0.
    if not 0 < total or stop is not None and not 0 < stop < total:
        raise ValueError("Invalid optimizer step")
    if path.exists():
        first, previous = restore(path, key, model, optimizer, order)
        if first == total:
            print("Epoch already complete. Checking export and metrics.")
    else:
        if any(output.iterdir()):
            raise ValueError("Use a new output directory or a matching checkpoint")
        model.export(output / "initial.json", policy)
    if not 0 <= first <= total or stop is not None and not first < stop < total:
        raise ValueError("Invalid optimizer step")
    then = time.perf_counter()
    for i in range(first, total):
        epoch, index = divmod(i, per_epoch)
        if i == first or not index:
            batches = permutation(epoch).split(batch)
        train_step(model, optimizer, training, batches[index], i, total, rate)
        step = i + 1
        if step % PERIOD == 0 or step in (stop, total):
            elapsed = previous + time.perf_counter() - then
            checkpoint(path, key, model, optimizer, order, step, elapsed)
            print(f"Checkpoint {step}/{total} in {elapsed:.3f}s", flush=True)
            if step == stop:
                return
    if first == total and (output / "metrics.json").is_file():
        metrics = json.loads((output / "metrics.json").read_bytes())
        if metrics["sha256"] != digest(final) or metrics["policy"] != policy:
            raise ValueError("Completed run has different weights")
        return
    elapsed = previous + time.perf_counter() - then
    model.export(final, policy)
    restored = Residual.load(final, policy)
    if not all(torch.equal(a, b) for a, b in zip(model.parameters(), restored.parameters(), strict=True)):
        raise ValueError("Export changed weights")
    result = dict(policy=policy, seed=seed, epochs=epochs, rate=rate, batch=batch, steps=total, parameters=sum(p.numel() for p in model.parameters()),
                  resumed=first, seconds=elapsed, setup=then-start, sha256=digest(final),
                  train=evaluate(restored, training), validation=evaluate(restored, validation) if validation else None)
    result.update(wall=time.perf_counter()-start, peakKiB=resource.getrusage(resource.RUSAGE_SELF).ru_maxrss)
    save(output / "metrics.json", result)
    print(result)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--stop-step", type=int)
    parser.add_argument("--policy", type=Path)
    parser.add_argument("--root", type=Path, default=Path("temp"))
    parser.add_argument("--seed", type=int, default=SEED)
    parser.add_argument("--batch", type=int, default=BATCH)
    parser.add_argument("--epochs", type=int, default=1)
    parser.add_argument("--rate", type=float, default=RATE)
    args = parser.parse_args()
    if args.cache.is_file() and not args.policy:
        parser.error("A view requires --policy for source verification")
    if min(args.batch, args.epochs) < 1 or not 0 < args.rate < math.inf:
        parser.error("Expected positive batch, epochs and rate")
    run(args.cache, args.output, args.stop_step, base=args.policy, inputs=args.root,
        seed=args.seed, batch=args.batch, epochs=args.epochs, rate=args.rate)
