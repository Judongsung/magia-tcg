import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { addUnit, scenario } from '../helpers/scenario.mjs'
import { openCatalog, transaction } from '../../scripts/ai-training/catalog/database.ts'
import { search, selection, stats } from '../../scripts/ai-training/catalog/search.ts'
import { indexSource } from '../../scripts/ai-training/catalog/selfplay.ts'

function sample(t) {
  const db = openCatalog(':memory:')
  const folder = mkdtempSync(join(tmpdir(), 'magia-catalog-'))
  t.after(() => {
    db.close()
    rmSync(folder, { recursive: true, force: true })
  })
  mkdirSync(join(folder, 'batch-0'))
  writeFileSync(join(folder, 'batch-0', 'complete.json'), JSON.stringify({ count: 4, files: { 'matches.jsonl': 'block' } }))
  const cards = [{ cardId: 'seria-goddess', count: 2 }]
  const roster = ['weaver', 'other'].map(id => ({ id, faction: 'cult', heroId: id, cards }))
  const order = ['train', 'validation'].flatMap((split, i) => [0, 1].map(start => ({
    split, start, fixture: { seed: i + 42, tier: 'original', a: 0, b: 1 }, matchId: 2 * i + start + 1,
  })))
  const source = {
    identity: { schedule: 'schedule', blocks: ['block'] },
    plan: { policy: 'model', catalog: 'data', temperature: .5, roster },
    order,
    replay(spec, visit) {
      const state = scenario('seria-goddess')
      const unit = addUnit(state, 0, 'seria-goddess', ['taunt'])
      const target = addUnit(state, 1, 'seria-goddess')
      const choices = ['hero', target.instanceId].map(id => ({
        action: { type: 'attack', attackerId: unit.instanceId, target: id },
      }))
      state.players[0].deck = []
      state.players[0].hand.push({ instanceId: state.nextInstanceId++, cardId: 'seria-goddess' })
      for (const step of [1, 3]) {
        unit.attacked = step === 3
        visit(state, null, null, {
          step, turn: 17, owner: 0, selected: 1, greedy: 0, entropy: .5, scores: [1, 0],
          groups: [0, 0], sampled: false, outOfTurn: false,
        }, choices, [.88, .12])
      }

      return { match: { turns: 20, result: { winner: spec.start, reason: 'fatigue' }, stateHash: 'end' } }
    },
  }

  return { db, folder, source }
}

test('카드 목록과 영역을 재사용하고 같은 카드의 서로 다른 복사본과 이전 상태를 구분한다', t => {
  const { db, folder, source } = sample(t)
  assert.equal(indexSource(db, folder, source).decisions, 8)
  assert.ok(indexSource(db, folder, source).reused)
  assert.equal(db.prepare('SELECT count(*) n FROM decks').get().n, 2)
  assert.equal(db.prepare('SELECT count(*) n FROM decklists').get().n, 1)
  const zones = db.prepare('SELECT * FROM positions WHERE seat=0 ORDER BY decision_id').all()
  assert.equal(zones[0].hand, zones[1].hand)
  assert.notEqual(zones[0].board, zones[1].board)
  assert.equal(db.prepare('SELECT cards FROM zone_totals WHERE id=?').get(zones[0].hand).cards, 2)
  assert.equal(db.prepare('SELECT count(*) n FROM keywords').get().n, 8)
  assert.equal(db.prepare('SELECT count(*) n FROM candidates').get().n, 16)
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), [])
})

test('복합 검색은 선택한 행동과 해당 좌석의 결과를 찾고 학습 추출은 대진당 하나의 시드만 반환한다', t => {
  const { db, folder, source } = sample(t)
  indexSource(db, folder, source)
  const filters = { seat: 'second', timing: 'active', result: 'loss', 'max-deck': '0', 'from-turn': '9',
    action: 'attack', hand: 'seria-goddess', 'target-card': 'seria-goddess' }
  const rows = search(db, filters)
  assert.equal(rows.length, 4)
  assert.ok(rows.every(row => row.target_card === 'seria-goddess' && !row.picked_top && row.probability === .12))
  assert.equal(stats(db, { ...filters, split: 'train' })[0].games, 1)
  assert.equal(search(db, { timing: 'reaction' }).length, 0)
  db.exec('UPDATE decisions SET off_turn=1 WHERE id=8')
  assert.equal(search(db, { timing: 'reaction' })[0].own_turn, 8)
  assert.equal(search(db, filters).length, 3)
  assert.equal(search(db, { deck: "' OR 1=1 --" }).length, 0)
  assert.throws(() => search(db, { seat: 'unknown' }))
  db.exec("INSERT INTO archives VALUES (1,'datasets/sample','digest',712); INSERT INTO game_rows SELECT 1,id,id-1,(id-1)*2,2 FROM matches")
  assert.deepEqual(selection(db, 'datasets/sample', filters).seeds, [42])
  assert.throws(() => selection(db, 'datasets/sample', { split: 'validation' }), /training/)
  assert.throws(() => selection(db, 'datasets/sample', { card: 'absent' }), /No matching/)
  db.exec("INSERT INTO comparisons VALUES ('a',1,0,1,'attack-target'); INSERT INTO comparison_tags VALUES ('a','hero-vs-unit')")
  assert.equal(search(db, { kind: 'attack-target', tag: 'hero-vs-unit' }).length, 1)
})

test('복원 실패와 잘못된 후보 참조는 전체 묶음을 롤백한다', t => {
  const { db, folder, source } = sample(t)
  const original = source.replay
  source.replay = (spec, ...args) => {
    if (spec.matchId === 3) throw new Error('Broken replay')
    return original(spec, ...args)
  }
  assert.throws(() => indexSource(db, folder, source), /match 3/)
  assert.equal(db.prepare('SELECT count(*) n FROM datasets').get().n, 0)
  source.replay = original
  indexSource(db, folder, source)
  assert.throws(() => transaction(db, () => db.exec('UPDATE decisions SET selected=99')), /FOREIGN KEY/)
  assert.equal(db.prepare('SELECT selected FROM decisions LIMIT 1').get().selected, 1)
})
