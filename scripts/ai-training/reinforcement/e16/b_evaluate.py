"""Audit saved A and B on separate E13 and imitation validation sets, preserving per-case changes."""
import argparse
from collections import Counter
import hashlib
from itertools import chain
import json
from pathlib import Path
import time

import torch
from torch.nn import functional as F

from b_cache import A_HASH, BASE, MICRO, SHARDS, TOLERANCE, Positions, digest, load, read, require, save
from b_sources import rows
from b_train import EPOCH, divergence, weights
from fit import MappedDataset
from model import Residual
from stage_a import VIEW
from store import read_view

A_VALIDATION = "29ed23542fb34d38cc25460075448f2f031f2af04562884dd22d148d88c92d84"


def compare(data, models, predictions):
    errors = [0.,0.]
    ties = [[],[]]
    output = []
    for ids in torch.arange(data.size).split(MICRO):
        features, pad = data.batch(ids)
        sizes = data.counts[ids].tolist()
        logits = [model(*features) for model in models]
        kl = divergence(*(pad(x).double() for x in logits))
        cached = [v.split(sizes) for v in logits]
        refs = [predictions[i] for i in ids.tolist()]
        for j, key in enumerate(("a","b")):
            ts = torch.tensor([s for p in refs for s in p[key]], dtype=torch.float32)
            require(torch.isfinite(ts).all() and torch.isfinite(logits[j]).all(), "Nonfinite prediction")
            errors[j] = max(errors[j], float((ts-logits[j]).abs().max()))
            different = pad(ts).argmax(1) != pad(logits[j]).argmax(1)
            for i in different.nonzero().flatten().tolist():
                p = refs[i]
                py, live = cached[j][i], torch.tensor(p[key])
                x,y = int(py.argmax()), int(live.argmax())
                gap = max(float(py[x]-py[y]), float(live[y]-live[x]))
                require(gap < TOLERANCE, "Non-tie disagreement")
                ties[j].append(dict(key=p["key"],step=p["step"],python=x,typescript=y,gap=gap))
        for i,p in enumerate(refs):
            require(len(p["a"]) == len(p["b"]) == sizes[i], "Candidate mismatch")
            output.append(dict(a=cached[0][i].tolist(), b=cached[1][i].tolist(), kl=float(kl[i])))
    require(max(errors) < TOLERANCE, "Score mismatch")

    return output, dict(error=errors, ties=ties)


def choice(x):
    return x.index(max(x))


def pair_metrics(items):
    return dict(total=len(items), correct=[sum(r[k] for r in items) for k in ("a","b")],
                corrected=sum(not r["a"] and r["b"] for r in items),
                regressed=sum(r["a"] and not r["b"] for r in items),
                changed=sum(r["first"] != r["last"] for r in items),
                preferred=[sum(r[k] == r["win"] for r in items) for k in ("first","last")],
                gained=sum(r["first"] != r["win"] == r["last"] for r in items),
                lost=sum(r["first"] == r["win"] != r["last"] for r in items),
                directlyCorrected=sum(r["first"] == r["lose"] and r["last"] == r["win"] for r in items),
                directlyRegressed=sum(r["first"] == r["win"] and r["last"] == r["lose"] for r in items))


def preference(data, values, dest):
    mass, pairs = weights(data.rows)
    picks = [(choice(s["a"]),choice(s["b"])) for s in values]
    kl = float(mass @ torch.tensor([s["kl"] for s in values],dtype=torch.float64) / mass.sum())
    detail = []
    loss = [0.,0.]
    total = sum(t[-1] for t in pairs)
    for i, win, lose, weight in pairs:
        row, s = data.rows[i], values[i]
        pair, = [p for p in row["records"] if {p["original"],p["alternative"]} == {win,lose}]
        margins = [s[k][win]-s[k][lose] for k in ("a","b")]
        first,last = picks[i]
        for k,d in enumerate(margins):
            loss[k] += weight * float(F.softplus(torch.tensor(-d,dtype=torch.float64))) / total
        detail.append(dict(id=pair["id"],seed=row["seed"],step=row["step"],vote=pair["vote"],
                           win=win,lose=lose,a=margins[0]>0,b=margins[1]>0,margins=margins,first=first,last=last))
    save(dest, detail)
    stats = dict(games=len({r["seed"] for r in data.rows}), decisions=data.size, candidates=len(data.scores),
                 unknown=sum(bool(r["unknown"]) for r in data.rows), changed=sum(a!=b for a,b in picks),
                 effectiveChanged=sum(picks[i][0]!=picks[i][1] for i in {p[0] for p in pairs}),
                 effectiveDecisions=len({p[0] for p in pairs}), rank=loss, kl=kl, mass=total, all=pair_metrics(detail))
    if data.rows[0]["split"] == "train":
        stats.update(full=pair_metrics([r for r in detail if abs(r["vote"])==1]),
                     half=pair_metrics([r for r in detail if abs(r["vote"])==.5]))

    return stats


def live_kl(rows):
    for r in rows:
        a,b = [torch.tensor([r[k]],dtype=torch.float64) for k in ("a","b")]
        r["kl"] = float(divergence(a,b)[0])


def e13(run, models):
    labels, cache = load(run)
    preds = list(chain.from_iterable(rows(run/f"pred-{i}.jsonl") for i in range(SHARDS)))
    split = {"train":[],"validation":[]}
    for r,p in zip(labels,preds,strict=True):
        order = hashlib.sha256(json.dumps(r["moves"],ensure_ascii=False,separators=(",",":")).encode()).hexdigest()
        require((p["key"],p["step"],p["order"]) == (r["stateHash"],r["step"],order), "Changed order")
        split[r["split"]].append(p)
    stats = {}
    for key, live in split.items():
        data = Positions(labels,cache,key)
        py, parity = compare(data,models,live)
        live_kl(live)
        changes = []
        for r,p,q in zip(data.rows,live,py,strict=True):
            picks = [choice(s[k]) for s in (p,q) for k in ("a","b")]
            if len(set(picks)) > 1:
                changes.append(dict(seed=r["seed"],step=r["step"],key=p["key"],typescript=picks[:2],
                                    python=picks[2:],moves={i:r["moves"][i] for i in picks}))
        save(run/f"{key}-changes.json", changes)
        stats[key] = dict(parity=parity, python=preference(data,py,run/f"{key}-python.json"),
                          typescript=preference(data,live,run/f"{key}-typescript.json"))

    return stats


def imitation(view, stage, run, models):
    require(digest(view)==VIEW and digest(stage/"validation.jsonl")==A_VALIDATION, "Wrong validation set")
    record = read_view(view)
    data = MappedDataset(view,record,"validation")
    keys = [r["hash"] for r in record["games"] if r["split"]=="validation" for _ in range(r["decisions"])]
    live = list(rows(run/"pred-imitation.jsonl"))
    for i,(key,p,old) in enumerate(zip(keys,live,rows(stage/"validation.jsonl"),strict=True)):
        block = data.pair[i]
        order = data.mapped(block)["orders"][i-data.first[block]].decode()
        require(key == p["key"] == old["id"] and p["step"] == data.labels[i,2] == old["step"] and
                p["order"] == old["order"] == order and p["a"] == old["scores"]["regions1"]
                and old["target"] == data.selected[i], "Wrong A, order or target")
    py, parity = compare(data,models,live)
    live_kl(live)
    result = dict(parity=parity)
    for key,values in (("python",py),("typescript",live)):
        cases = []
        losses = [0.,0.]
        changes = []
        for i, (item, target, weight) in enumerate(zip(values,data.selected.tolist(),data.weights.tolist(),strict=True)):
            a,b = choice(item["a"]),choice(item["b"])
            for n,k in enumerate(("a","b")):
                losses[n] -= weight * float(torch.tensor(item[k],dtype=torch.float64).log_softmax(0)[target])/data.size
            cases.append((a==target,b==target))
            if a!=b:
                changes.append(dict(id=keys[i],step=live[i]["step"],target=target,before=a,after=b))
        result[key] = dict(correct=[sum(pair[i] for pair in cases) for i in (0,1)], loss=losses,changed=len(changes),
                           gained=cases.count((False,True)),lost=cases.count((True,False)),
                           kl=sum(x["kl"]*w for x,w in zip(values,data.weights.tolist(),strict=True))/data.size)
        save(run/f"imitation-{key}.json",changes)
    require(result["python"]["correct"][0]==1982 and result["typescript"]["correct"][0]==1988, "A drift")

    return result


@torch.no_grad()
def evaluate(view, stage, run):
    start = time.monotonic()
    a,b = stage/"regions/epoch-1.json", run/"model"/EPOCH
    info = read(run/"model/metrics.json")
    require(digest(a)==A_HASH==info["config"]["a"] and digest(b)==info["sha256"], "Model mismatch")
    models = [Residual.load(p,BASE) for p in (a,b)]
    report = e13(run,models)
    report["imitation"] = imitation(view,stage,run,models)
    cases = read(run/"tactics.json")
    require(len({r["id"] for r in cases})==32, "Tactical set size")
    report["tactics"] = dict(won=[sum(r[k]["won"] for r in cases) for k in ("before","after")],
                             missed=[r["id"] for r in cases if r["missed"]],changed=[r["id"] for r in cases if r["changed"]])
    report["seconds"] = time.monotonic()-start
    save(run/"report.json",report)
    print("seconds", report["seconds"],report["tactics"])


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("view",type=Path)
    parser.add_argument("stage",type=Path)
    parser.add_argument("run",type=Path)
    args = parser.parse_args()
    evaluate(args.view,args.stage,args.run)
