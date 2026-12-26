import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { catalogHash } from '../../src/storage/battle/human.ts'
import { MAX_PER_SOURCE } from '../../scripts/ai-training/policy/actions.ts'
import { MAX_VALUE, POLICY_COLUMNS, POLICY_VERSION } from '../../scripts/ai-training/policy/features.ts'
import { decisionStratum, distribution } from '../../scripts/ai-training/reinforcement/preference/balance/strata.ts'

function decision(turn, first, action, fields = {}) {
  const columns = { turn: Math.min(MAX_VALUE, turn), ['action.' + action]: 1, ...fields }
  const row = Int8Array.from(POLICY_COLUMNS, name => columns[name] ?? 0)

  return decisionStratum(row, turn, first)
}

test('훈련 후보의 own은 좌석 번호와 관계없이 판단자이며 생명력은 전장과 별개다', () => {
  const row = decision(4, false, 'attack', {
    'own.units': 1, 'enemy.units': 2, 'own.attack': 5, 'enemy.attack': 3,
    'own.unitHealth': 4, 'enemy.unitHealth': 3, 'own.health': 15, 'enemy.health': 16,
  })
  assert.deepEqual(row, { start: 'second', board: 'ahead', health: 'behind', hp: -1,
    phase: 'early', action: 'attack', role: 'trade', ownTurn: true, primary: true })
  const tied = decision(5, true, 'attack', { hero: 1, 'own.units': 1, 'enemy.attack': 1 })
  assert.equal(tied.board, 'even')
  assert.equal(tied.role, 'face')
  assert.equal(tied.phase, 'middle')
  assert.equal(decision(129, true, 'end-turn').phase, 'late')
})

test('효과가 겹치면 전개를 우선하고 아무 주문이나 자원 획득으로 세지 않는다', () => {
  assert.equal(decision(1, true, 'summon', { chosenDraw: 1 }).role, 'develop')
  assert.equal(decision(2, false, 'mana-token').role, 'resource')
  assert.equal(decision(2, false, 'cast', { 'active.searchCard': 1 }).role, 'resource')
  assert.equal(decision(2, false, 'cast', { 'effect.draw': 1 }).role, 'other')
  assert.equal(decision(2, false, 'hero-power', { chosenSummon: 1 }).role, 'develop')
  assert.throws(() => decision(1, true, 'cast', { 'action.attack': 1 }))
  assert.throws(() => decision(1, true, 'cast', { turn: 2 }))
})

test('전체 집계는 유지하고 응수와 후속 결정, 후보 상한 도달을 순서대로 한 번만 제외한다', () => {
  const counts = distribution()
  for (const [i, turn, action] of [[0, 1, 'select-effect'], [1, 2, 'place-summon'], [2, 2, 'cast'], [3, 2, 'attack']]) {
    counts.add({ ...decision(turn, false, action), atLimit: i !== 3 }, 'sample')
  }
  assert.deepEqual(counts.excluded, { offTurn: 1, followUp: 1, atLimit: 1 })
  assert.equal(counts.all['second-even'].count, 4)
  assert.equal(counts.pool['second-even'].count, 1)
  assert.deepEqual(counts.pool['second-even'].archetype, { sample: 1 })
})

test('국면 목록은 원본 해시로 연결하며 검증 시드가 섞이면 완료하지 않는다', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'ai-inventory-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const write = (name, data) => writeFileSync(join(dir, name), data)
  const json = (name, data) => write(name, JSON.stringify(data))
  const hash = bytes => createHash('sha256').update(bytes).digest('hex')
  const run = out => execFileSync(process.execPath, ['scripts/ai-training/reinforcement/preference/balance/inventory.ts',
    dir, join(dir, out), dir], { stdio: 'pipe' })
  const games = [0, 1].map(startingPlayer => ({
    match: { seed: 17, matchId: startingPlayer, startingPlayer, stateHash: 'game-' + startingPlayer,
      deckIds: ['left', 'right'], actionCount: 1, result: { winner: 0 } },
    actions: [{ owner: 0, turn: startingPlayer + 1, matchId: startingPlayer, step: 1, action: { type: 'end-turn' } }],
  }))
  const labels = games.map(({ match, actions }) => JSON.stringify({ seed: match.seed, hash: match.stateHash,
    labels: [[2, 1, actions[0].turn, 1, 0, [0, 1]]] })).join('\n') + '\n'
  const bytes = Buffer.concat([1, 2].flatMap(turn => ['cast', 'end-turn'].map(action =>
    Buffer.from(POLICY_COLUMNS.map(key => key === 'turn' ? turn : Number(key === 'action.' + action))))))

  mkdirSync(join(dir, 'pairs'))
  mkdirSync(join(dir, 'policy'))
  json('schedule.json', { catalog: await catalogHash(), pool: ['left', 'right'].map(id => ({ deck: { id } })) })
  json('pairs/0.json', games.reverse())
  json('input-hashes.json', { dataHashes: { train: { candidates: hash(bytes), labels: hash(labels) } } })
  json('policy/manifest.json', { version: POLICY_VERSION, limit: MAX_PER_SOURCE, columns: POLICY_COLUMNS,
    splits: { train: { games: 2, decisions: 2, candidates: 4 } } })
  write('policy/train.bin', bytes)
  write('policy/train.jsonl', labels)
  write('policy/validation.jsonl', '')
  write('policy/test.jsonl', '')
  run('ok')
  const lines = readFileSync(join(dir, 'ok/decisions.jsonl'), 'utf8').trim().split('\n').map(s => JSON.parse(s))
  assert.deepEqual(lines.map(line => line.decisions[0].start), ['first', 'second'])
  assert.ok(lines.every(line => !('result' in line) && line.decisions[0].action === 'end-turn'))
  json('policy/test.jsonl', { seed: 17 })
  assert.throws(() => run('bad'), /held-out match/)
})
