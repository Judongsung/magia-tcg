"""E36 invariants and fault injection. No private recordings or network required."""
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
import gzip
import json
import subprocess
import sys
import unittest

import numpy as np
import torch

ROOT = Path(__file__).resolve().parent
sys.path.insert(1, str(ROOT / "reinforcement"))
from pretraining.corpus import eligible, prepare, validate
from pretraining.model import partitions
from pretraining.phases import AI, BASIC, HUMAN, JOINT, SCAN
from pretraining.recovery import restore as unpack, snapshot
from pretraining.replay import Replays, player_weights
from pretraining.run import rate, restore
from pretraining.statistics import ANCHOR, BULK, IMITATE, RANK, frequency_table, groups, column_scaler, weights
from pretraining.storage import Checkpoints, atomic, claim, encode, exclusive, save, sha
from pretraining.streams import batches, remap, steps


class Durability(unittest.TestCase):
    def setUp(self):
        self.tmp = TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)

    def test_incomplete_write_and_exclusive_lock(self):
        dest = self.root / "state.json"
        claim(dest, {"key": 5})
        with self.assertRaises(ValueError):
            claim(dest, {"key": 6})
        with self.assertRaises(RuntimeError):
            with atomic(dest) as f:
                f.write(b"{")
                raise RuntimeError("simulate I/O interruption")
        self.assertEqual(json.loads(dest.read_bytes()), {"key": 5})
        with exclusive(self.root):
            with self.assertRaises(OSError):
                with exclusive(self.root):
                    pass
        with exclusive(self.root):
            pass

    def test_kill_between_payload_and_receipt(self):
        directory = self.root / "jobs"
        store = Checkpoints(directory, "source1")
        store.publish(dict(step=1, value=torch.tensor([1])))
        # A separate interpreter terminates abruptly, without running finally.
        code = """
from pretraining import storage
from pathlib import Path
import os, sys
s = storage.Checkpoints(Path(sys.argv[1]), "source1")
storage.save = lambda *args: os._exit(48)
s.publish(dict(step=2, value=2))
"""
        r = subprocess.run([sys.executable, "-B", "-c", code, str(directory)], cwd=ROOT)
        self.assertEqual(r.returncode, 48)
        self.assertEqual(store.load()["step"], 1)
        store.publish(dict(step=2, value=2))
        store.publish(dict(step=3, value=3))
        self.assertEqual(len(store.receipts()), 2)
        store.receipts()[0].with_suffix(".pt").write_bytes(b"truncated")
        self.assertEqual(store.load()["step"], 2)
        with self.assertRaises(ValueError):
            Checkpoints(directory, "different-run")
        self.assertEqual(len(store.receipts()), 1)
        store.publish(dict(step=3, value="resumed"))
        self.assertEqual(store.load()["value"], "resumed")
        for path in store.receipts():
            path.with_suffix(".pt").write_bytes(b"invalid")
        with self.assertRaisesRegex(ValueError, "No valid checkpoint"):
            store.load()

    def test_corrupt_newer_generation_cannot_evict_fallback(self):
        store = Checkpoints(self.root, "run")
        store.publish(dict(step=64))
        store.publish(dict(step=96))
        store.receipts()[0].write_bytes(b"{")
        self.assertEqual(store.load()["step"], 64)
        store.publish(dict(step=70))
        self.assertEqual(store.receipt(64)["step"], 64)
        with self.assertRaisesRegex(ValueError, "overwrite"):
            store.publish(dict(step=70))
        store.receipts()[0].with_suffix(".pt").write_bytes(b"cutoff")
        self.assertEqual(store.load()["step"], 64)

    def test_portable_snapshot_strips_games_and_restores_stage(self):
        for file in ("run.json", "statistics.json", "plan.json"):
            save(self.root / file, {})
        path = self.root / JOINT
        store = Checkpoints(path, "source")
        store.publish(dict(step=5, value=torch.tensor([2])))
        save(path / "at-3.json", {"policy": 1})
        save(path / "private-data.json", {})
        zip_path = self.root / "recovery.zip"
        checksum = snapshot(self.root, zip_path, JOINT, 5)
        target = self.root / "copy"
        with self.assertRaises(ValueError):
            unpack(zip_path, "wrong", target)
        self.assertFalse(target.exists())
        unpack(zip_path, checksum, target)
        self.assertEqual(Checkpoints(target/JOINT, "source").load()["value"].item(), 2)
        self.assertTrue((target/JOINT/"at-3.json").exists())
        self.assertFalse((target/JOINT/"private-data.json").exists())
        with self.assertRaises(FileExistsError):
            unpack(zip_path, checksum, target)

    def test_archive_resumes_verified_scan_prefix_and_fixed_evaluation(self):
        save(self.root/"run.json", {"mode": "full"})
        save(self.root/"evaluation.json", {"fixtures": []})
        (self.root/"scan").mkdir()
        for i in range(3):
            (self.root/"scan"/f"{i:06d}.json.gz").write_bytes(gzip.compress(encode(i)))
        target = self.root/"resumed"
        archive = self.root/"copy.zip"
        checksum = snapshot(self.root, archive, SCAN, 2)
        unpack(archive, checksum, target)
        self.assertTrue((target/"evaluation.json").exists())
        self.assertEqual(len(list((target/"scan").glob("*.gz"))), 2)
        self.assertEqual(gzip.decompress((target/"scan"/"000001.json.gz").read_bytes()), b"1")

    def test_workers_shutdown_on_early_exit(self):
        with Replays(self.root, 1) as workers:
            self.assertTrue(workers.schema()["catalog"])
            self.assertTrue(workers.schema()["definitions"])
            self.assertEqual(len(workers.processes), 1)
        self.assertIsNotNone(workers.processes[0].poll())

    def test_exact_random_stream_optimizer_and_model_after_reload(self):
        torch.manual_seed(42)
        def make():
            m = torch.nn.Linear(5, 2)
            return m, torch.optim.AdamW(m.parameters(), lr=.02)
        def update(m, opt):
            opt.zero_grad()
            m(torch.randn(7, 5)).square().sum().backward()
            opt.step()
        m, opt = make()
        update(m, opt)
        store = Checkpoints(self.root, "seed42")
        store.publish(dict(step=1, torch=torch.get_rng_state(), model=m.state_dict(), optimizer=opt.state_dict()))
        update(m, opt)
        other, optimizer = make()
        restore(other, optimizer, store.load())
        update(other, optimizer)
        for a, b in zip(m.parameters(), other.parameters(), strict=True):
            self.assertTrue(torch.equal(a, b))

    def test_exclude_before_replay_and_validate_teachers(self):
        def game(seed):
            decks = [dict(id=x, cards=[dict(count=30, cardId="card")]) for x in ("a", "b")]
            return dict(match=dict(deckIds=["a", "b"], startingPlayer=0, stateHash=str(seed), seed=seed,
                                   actionCount=1, result={"winner": 1}),
                        actions=[dict(step=1, owner=0, action={"type": "end-turn"})], decks=decks, teachers=[False]*2)
        beam = game(1)
        beam["teachers"] = [True, True]
        with self.assertRaises(ValueError):
            validate(beam, "e12", False)
        for invalid in (None, [], [0], [1,1], [2]):
            with self.assertRaises(ValueError):
                validate(dict(game(1), allowedSteps=invalid), "e9", False)
        self.assertEqual(validate(dict(game(1), allowedSteps=[1]), "e9", False), (1, "1"))
        manifest = dict(version=1, files=[], catalog="cards", heldOutSeeds=[9])
        for name, values in [("beam", [beam]), ("e12", [game(2), game(2), game(3), game(9)])]:
            data = gzip.compress(b"\n".join(map(encode, values)))
            path = self.root / (name + ".gz")
            path.write_bytes(data)
            manifest["files"].append(dict(source=name, path=path.name, count=len(values), sha256=sha(data), kind="games"))
        save(self.root/"manifest.json", manifest)
        audit = prepare(self.root, self.root/"store", {"reserved":[sha(b"3")]}, {"catalog":"cards"}, "smoke", {})
        self.assertEqual(audit["counts"], {"beam":1, "e12":1})
        self.assertEqual(audit["dropped"], {"heldOut":2, "duplicateMatch":1})

    def test_split_matches_typescript(self):
        script = """
import { sources } from './reinforcement/preference/selection.ts'
const fixtures = Array.from({length:512}, (_,i)=>({seed:i+1,split:'train'}))
console.log(JSON.stringify(sources(fixtures).filter(f=>f.split==='train').map(f=>f.fixture.seed)))
"""
        expected = subprocess.check_output(["node", "--input-type=module", "-e", script], cwd=ROOT)
        self.assertEqual(set(json.loads(expected)), {s for s in range(1, 513) if eligible(s)})


class Streams(unittest.TestCase):
    def test_weighted_cells_and_shared_seat(self):
        rows = [dict(index=i, owner=0, cell=c, teacher=i==1)
                for i, c in [(0, "a"), (0, "a"), (1, "a"), (2, "b")]]
        block = dict(kind="games", source="mixed")
        self.assertEqual([len(a) for _, a in groups(rows, block)], [4,1])
        plan = dict(weights=frequency_table({BULK:{"a":{"mixed":2}, "b":{"mixed":1}},
                                             IMITATE:{"a":{"mixed":1}}}))
        weights({"records":rows}, block, plan)
        self.assertAlmostEqual(sum(r[BULK] for r in rows),1.)
        self.assertAlmostEqual(rows[-1][BULK],.5)
        self.assertAlmostEqual(rows[2][IMITATE],1.)
        self.assertNotIn(IMITATE, rows[0])

    def test_cross_block_rank_mass_and_legacy_pooling(self):
        plan = dict(rankTotals={"same": 1.5, "other": .2},
                    weights={RANK: {"a": {"old": 1/1.2}}, BULK: {"a": {"legacy": .5}}})
        rows = []
        for key, w in (("same", .8), ("other", .2), ("same", .7)):
            item = dict(cell="a", rankGroup=key, confidence=w)
            weights({"records": [item]}, dict(kind="pairs", source="old"), plan)
            rows.append(item[RANK])
        self.assertAlmostEqual(sum(rows), 1.)
        self.assertAlmostEqual(rows[1], .2/1.2)
        for source in ("e9", "e11"):
            row = dict(cell="a", index=0, owner=0, teacher=False)
            weights({"records":[row]}, dict(kind="games", source=source), plan)
            self.assertEqual(row[BULK], .5)

    def test_memory_budget_preserves_all_examples_and_constant_scaler(self):
        rows = [dict(packet={"tokens": [0]*s}, count=m) for s, m in [(50, 5)]*4+[(365, 48)]*2]
        parts = list(partitions(rows, 16))
        self.assertEqual(list(map(len, parts)), [4, 1, 1])
        self.assertEqual(sum(parts, []), rows)
        _, inverse = column_scaler(np.array([4., 1.]), np.array([8.0000001, 1.]),
                                   2, np.array([2, 0]), np.array([2, 1]))
        np.testing.assert_allclose(inverse, [0., 2.])

    def test_players_grouped_by_deck_and_game(self):
        rows = [dict(index=i, deck=d, cell=c) for i,d,c in
                [(0,0,"a"), (0,0,"a"), (1,0,"a"), (2,1,"a"), (3,0,"b")]]
        player_weights(dict(records=rows))
        self.assertEqual([r["policy"] for r in rows], [.0625, .0625, .125, .25, .5])
        packet = dict(state=[[0,[0,8,1,2]],[1,[1,5]]])
        self.assertEqual(remap(dict(records=[dict(packet=packet)]), [7, None]),2)
        self.assertEqual(packet["state"],[(0,[7,8])])

    def test_resume_mid_shard_and_same_ai_tail(self):
        blocks, counts = [], {ANCHOR:0, BULK:0, RANK:0}
        for i, (source, n, key) in enumerate([("beam",521,ANCHOR),("old",589,BULK),
                                             ("e16",19,RANK),("beam",963,ANCHOR),("mixed",636,BULK)]):
            blocks.append(dict(key=str(i), source=source, rows=n, kind="pairs" if key==RANK else "games",
                               columns=sha(encode(["v"]))))
            counts[key] += n
        def block(b):
            return dict(decisions=b["rows"], columns=["v"],
                        records=[dict(index=i, owner=0, cell="a", copies=1, packet={"state":[]}, teacher=False,
                                      confidence=1., rankGroup="g")
                                 for i in range(b["rows"])])
        workers = SimpleNamespace(block=block, ordered=map)
        plan = dict(blocks=blocks, counts=counts, vocabulary=["v"], rankTotals={"g":1.}, weights={
            IMITATE:{"a":{"beam":1/counts[ANCHOR]}},
            ANCHOR:{"a":{"beam":1/counts[ANCHOR]}}, RANK:{"a":{"e16":1/counts[RANK]}},
            BULK:{"a":{s:1/counts[BULK] for s in ("old","mixed")}}})
        player = dict(records=[dict(index=i,policy=.05) for i in range(20)],decisions=20)
        schedule = steps(plan, player)
        def run(stage, first=0):
            return [[(r["key"],r["index"]) for r in rows if "key" in r]
                    for rows in batches(workers,plan,player,stage,first,schedule[stage])]
        for stage in schedule:
            result = run(stage)
            self.assertEqual(result[1:],run(stage,1))
            ids = [pair for row in result for pair in row]
            self.assertEqual(len(ids), len(set(ids)))
            self.assertGreater(rate(stage,0,schedule),0)
        self.assertEqual(run(AI), run(HUMAN))
        self.assertEqual(sum(map(len,run(JOINT))),counts[BULK]+counts[ANCHOR])
        self.assertEqual(sum(map(len,run(BASIC))),counts[ANCHOR])


if __name__ == "__main__":
    unittest.main()
