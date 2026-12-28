import assert from 'node:assert/strict'
import { hash } from 'node:crypto'
import { mkdtempDisposableSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { restoreSteps } from '../../scripts/ai-training/catalog/automatic.ts'
import { CATALOG_VERSION, checkPolicies, openCatalog } from '../../scripts/ai-training/catalog/database.ts'

function legacy(t, broken = false) {
  const tmp = mkdtempDisposableSync(join(tmpdir(), 'catalog-upgrade-'))
  t.after(() => tmp.remove())
  const file = join(tmp.path, 'catalog.sqlite')
  const db = new DatabaseSync(file)
  // v1 had no seat policy and required every candidate score and probability.
  db.exec(readFileSync(new URL('../../scripts/ai-training/catalog/schema.sql', import.meta.url), 'utf8'))
  db.exec(`PRAGMA application_id=0x4D544347; PRAGMA user_version=1;
    CREATE TABLE seats(fixture_id INTEGER, seat INTEGER, deck_id INTEGER, PRIMARY KEY(fixture_id,seat));
    CREATE TABLE decisions(id INTEGER PRIMARY KEY, match_id INTEGER, step INTEGER, decision_no INTEGER, turn INTEGER,
      owner INTEGER, off_turn INTEGER, sampled INTEGER, selected INTEGER, greedy INTEGER NOT NULL, entropy REAL NOT NULL);
    CREATE TABLE candidates(decision_id INTEGER, ordinal INTEGER, move_id INTEGER, source_group INTEGER, score REAL NOT NULL,
      probability REAL NOT NULL, PRIMARY KEY(decision_id,ordinal));
    CREATE VIEW decision_search AS SELECT * FROM decisions;
    INSERT INTO decklists VALUES (2,'list');
    INSERT INTO decks VALUES (5,'deck','strategy','hero','empire',2);
    INSERT INTO moves(id,action) VALUES (7,'attack'),(8,'end-turn');`)
  const line = {
    match: { matchId: 1, seed: 99, startingPlayer: 0, stateHash: 'position', actionCount: 2 },
    actions: [
      { matchId: 1, owner: 0, step: 1, turn: 0, action: { type: 'mulligan' } },
      { matchId: 1, owner: 1, step: 2, turn: 1, action: { type: 'attack' } },
    ],
    decisions: [{ owner: 1, step: 2, turn: 1 }],
  }
  const raw = JSON.stringify(line) + '\n'
  const log = join(tmp.path, 'matches.jsonl')
  writeFileSync(log, raw)
  db.prepare('INSERT INTO datasets(id,folder,schedule_hash,policy_hash,catalog_hash,temperature) VALUES (3,?,?,?,?,.5)')
    .run(tmp.path, 'schedule', 'unrecognized-legacy-hash', 'catalog')
  db.prepare('INSERT INTO batches VALUES (3,1,1,?,?)').run('matches.jsonl', hash('sha256', raw))
  db.exec(`INSERT INTO fixtures VALUES (12,3,0,99,'medium');
    INSERT INTO seats VALUES (12,0,5),(12,1,5);
    INSERT INTO matches(id,fixture_id,starter,winner,state_hash) VALUES (10,12,0,1,'position');
    INSERT INTO decisions VALUES (17,10,2,0,1,1,1,0,0,0,.52);
    INSERT INTO candidates VALUES (17,0,7,0,1.2,.67),(17,1,8,1,-.5,.33);
    INSERT INTO comparisons VALUES ('test',17,0,1,'different');
    INSERT INTO trials VALUES ('test',0,1,0),('test',1,0,1);`)
  if (broken) db.exec('UPDATE seats SET deck_id=99')
  db.close()

  return { file, log }
}

test('v1의 좌석, 판단, 후보, 비교를 보존하고 확인되지 않은 이름과 대안 제안자는 추측하지 않는다', t => {
  const { file, log } = legacy(t)
  assert.throws(() => openCatalog(file, true), /migrate/)
  const db = openCatalog(file)
  try {
    assert.equal(db.prepare('PRAGMA user_version').get().user_version, CATALOG_VERSION)
    assert.equal(db.prepare('PRAGMA foreign_keys').get().foreign_keys, 1)
    assert.equal(db.prepare('SELECT count(*) n FROM policies').get().n, 1)
    const row = db.prepare('SELECT * FROM trial_search WHERE round=1').get()
    assert.equal(row.actor, 'unrecognized-legacy-hash')
    assert.equal(row.follow_actor, row.actor)
    assert.equal(row.proposer, null)
    assert.equal(row.decision_id, 17)
    assert.equal(db.prepare('SELECT score FROM candidates WHERE decision_id=17 AND ordinal=1').get().score, -.5)
    assert.deepEqual(restoreSteps(db), { games: 1, added: 1 })
    assert.deepEqual(restoreSteps(db), { games: 1, added: 0 })
    assert.equal(db.prepare('SELECT count(*) n FROM action_policies').get().n, 2)
    writeFileSync(log, 'changed')
    assert.throws(() => restoreSteps(db), /Checksum mismatch/)
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), [])
    checkPolicies(db)
  } finally {
    db.close()
  }
  const again = openCatalog(file, true)
  assert.equal(again.prepare('SELECT count(*) n FROM dataset_players').get().n, 1)
  again.close()
})

test('손상된 v1의 이전 실패 시 테이블·버전·기존 행을 모두 복구한다', t => {
  const { file } = legacy(t, true)
  assert.throws(() => openCatalog(file), /upgrade aborted/)
  const db = new DatabaseSync(file, { readOnly: true })
  assert.equal(db.prepare('PRAGMA user_version').get().user_version, 1)
  assert.equal(db.prepare("SELECT count(*) n FROM sqlite_schema WHERE name='policies'").get().n, 0)
  assert.equal(db.prepare('SELECT count(*) n FROM candidates').get().n, 2)
  assert.equal(db.prepare('SELECT count(*) n FROM decision_search').get().n, 1)
  db.close()
})
