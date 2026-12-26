"""Reconcile the pinned E13 archives. No original SQLite or test games are needed."""
import argparse
from collections import Counter, defaultdict
import json
from pathlib import Path

from model import digest
from stage_a import BASE
from cache import save

OLD = Path("datasets/reinforcement/preferences/e13-expanded-2048-7afe696")
NEW = Path("datasets/reinforcement/positions/e13-8535b4d")
LABELS = Path("datasets/reinforcement/labels/e13-multi-8535b4d")
ARCHIVE = "38b8174d5cb3b1f7781f24558f95588186277d6e5bb3072da9e834f0f652fae3"
SHARDS = 3


def require(value, message):
    if not value:
        raise ValueError(message)


def read(path):
    return json.loads(path.read_bytes())


def rows(path):
    with path.open() as stream:
        for line in stream:
            yield json.loads(line)


def compare(left, right, fields):
    for name in fields.split():
        require(left[name] == right[name], f"Mismatch in {name} for {right.get('id')}")


def verify(root):
    spec = read(root / "manifests/index.json")
    bundle, = [b for b in spec["archives"] if b["path"] == "datasets/preferences/e13-multi.tar.gz"]
    require(digest(root / bundle["path"]) == bundle["sha256"] == ARCHIVE, "Unexpected E13 archive")
    for name, sha in bundle["files"].items():
        require(digest(Path(name)) == sha, f"Damaged restored input {name}")
    old, new = [read(p / "manifest.json") for p in (OLD, NEW)]
    source = read(LABELS / "source.json")
    for folder, manifest in ((OLD, old), (NEW, new)):
        for name, sha in manifest["files"].items():
            require(digest(folder / name) == sha, f"Bad {name}")
        require(source["policy"] == manifest["files"]["policy.json"] == BASE and
                source["catalog"] == manifest["catalog"] and source["schedule"] == manifest["files"]["schedule.json"],
                "Different source models, catalogs or schedules")
    require(source["prior"] == digest(OLD / "manifest.json") and source["positions"] == digest(NEW / "manifest.json")
            and source["rounds"] == 2 and source["temperature"] == .5, "Wrong source")
    return source, old


def points(winner, owner):
    require(winner in (0, 1, None) and owner in (0, 1), "Bad seat")
    return .5 if winner is None else float(winner == owner)


def delta(paths, owner):
    left, right = paths
    return points(right["result"]["winner"], owner) - points(left["result"]["winner"], owner)


def votes(initial, trials, owner, split):
    # Each trial scores alternative relative to original. Screening is not a vote.
    if split == "validation":
        require(not trials, "Validation has training trials")
        return initial
    require(split == "train" and len(trials) == (2 if initial else 0), "Incorrect follow-up count")
    values = [delta(t["paths"], owner) for t in trials]
    require(values == [t["points"] for t in trials], "Bad trial outcome")
    return sum(values) / 2


def rounds(old):
    folder = OLD / "repeat"
    manifest = read(folder / "complete.json")
    identity = manifest["identity"]
    require(old["repeat"] == digest(folder / "complete.json") and identity["dataset"] == old["collection"]
            and identity["rounds"] == 2 and identity["policy"] == BASE, "Bad repeat binding")
    items = defaultdict(list)
    for i, sha in enumerate(manifest["checksums"]):
        path = folder / f"round-{i}.jsonl"
        require(sha == digest(path), "Bad repeat file")
        for r in rows(path):
            group = items[r["seed"]]
            require(len(group) == r["round"] == i, "Duplicate or unordered round")
            group.append(r)

    return items


def appended():
    manifest = read(LABELS / "complete.json")
    require(manifest["digest"] == digest(LABELS / "source.json"), "Bad label source")
    labels = {}
    for mark in manifest["markers"]:
        path = LABELS / f"labels-{len(labels)}.jsonl"
        require(mark["offset"] == len(labels) and mark["checksum"] == digest(path)
                and mark["digest"] == manifest["digest"], "Label block mismatch")
        batch = list(rows(path))
        require(len(batch) == mark["size"] and sum(bool(r["points"]) for r in batch) == mark["informative"]
                and sum(bool(r["vote"]) for r in batch) == mark["effective"], "Block counts")
        for r in batch:
            require(r["id"] not in labels, "Repeated label")
            labels[r["id"]] = r

    return labels


def build(root, output):
    source, old = verify(root)
    trials = rounds(old)
    labels = appended()
    require(len(labels) == source["count"] == 18410, "Missing comparisons")
    games, previous, seen = {}, {}, set()
    stats = Counter()
    outcomes = rows(OLD / "outcomes.jsonl")
    for folder in (OLD, NEW):
        for pos, index in zip(rows(folder / "positions.jsonl"), rows(folder / "index.jsonl"), strict=True):
            compare(pos, index, "id seed matchId step turn owner split tier")
            key, seed, split = pos["id"], pos["seed"], pos["split"]
            a, b = pos["original"], pos["alternative"]
            require(a != b and all(0 <= i < len(pos["actions"]) for i in (a,b)), "Bad candidate indices")
            if folder == OLD:
                require(seed not in games and key not in previous, "Duplicate baseline game")
                outcome = next(outcomes)
                require(outcome["id"] == key, "Wrong original outcome")
                games[seed] = dict(reference=pos, suffix=outcome["originalSuffix"], result=outcome["result"],
                                   finalHash=outcome["finalHash"], positions=[])
                previous[key] = pos
                recorded = a
                paths = [outcome, outcome["replay"]]
                repeat = trials.pop(seed, [])
                for trial in repeat:
                    compare(trial, pos, "seed matchId step turn tier owner")
                    require(trial["actions"] == [pos["actions"][a], pos["actions"][b]]
                            and trial["label"] == outcome["points"], "Wrong repeated arms")
            else:
                require(split == "train" and key not in seen, "Invalid extension")
                seen.add(key)
                compare(pos, games[seed]["reference"], "seed matchId split deckIds startingPlayer tier")
                recorded = index["recorded"]
                if key in previous:
                    prior = previous[key]
                    compare(pos, prior, "seed matchId step turn owner prefix actions stateHash")
                    require({a,b} == {prior["original"],prior["alternative"]} and recorded == prior["original"], "Reuse")
                    stats["reused"] += 1
                    continue
                outcome = labels.pop(key)
                compare(pos, outcome, "id seed matchId step turn owner original alternative")
                require(outcome["recorded"] == recorded, "Recorded action mismatch")
                paths, repeat = outcome["paths"], outcome["repeats"]
                if recorded not in (a,b):
                    stats["neither"] += 1
            initial = delta(paths, pos["owner"])
            require(initial == outcome["points"], "Incorrect initial result")
            vote = votes(initial, repeat, pos["owner"], split)
            if folder == NEW:
                require(vote == outcome["vote"], "Incorrect label direction")
            stats[split] += 1
            stats[split+"Screen"] += bool(initial)
            stats[split+"Effective"] += bool(vote)
            if split == "train":
                stats["full"] += abs(vote) == 1
                stats["half"] += abs(vote) == .5
                stats["prior" if folder == OLD else "additional"] += bool(vote)
            games[seed]["positions"].append(dict(pos=pos, recorded=recorded, initial=initial, vote=vote,
                seeds=[t["seeds"] for t in repeat], differences=[t["points"] for t in repeat],
                inputHash=outcome["inputHash"], randomState=outcome["randomState"]))
    require(not labels and not trials and not next(outcomes,None) and stats == Counter(
        train=20873, validation=223, trainScreen=2128, validationScreen=36, trainEffective=1153,
        validationEffective=36, full=233, half=920, prior=164, additional=989, reused=314, neither=456),
        f"Inconsistent counts {stats}")
    require(len(games) == 2686, "Game count")
    decisions = {(seed, x["pos"]["step"]) for seed,g in games.items() for x in g["positions"]
                 if x["pos"]["split"] == "train" and x["vote"]}
    require(len(decisions) == 1152, "Unexpected effective decision count")
    output.mkdir(exist_ok=True)
    files = {}
    for i in range(SHARDS):
        dest = output / f"source-{i}.jsonl"
        with dest.open("x") as stream:
            for game in list(games.values())[i::SHARDS]:
                stream.write(json.dumps(game, separators=(",",":"))+"\n")
        files[dest.name] = digest(dest)
    save(output / "source.json", dict(files=files, stats=stats, archive=ARCHIVE, source=source))
    print(stats, len(decisions))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("private", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    build(args.private, args.output)
