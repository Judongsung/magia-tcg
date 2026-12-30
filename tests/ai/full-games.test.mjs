import assert from 'node:assert/strict'
import test from 'node:test'
import { installTurnBoundary, observeTransition } from '../../scripts/ai-training/reinforcement/turnDifference/boundary.ts'

installTurnBoundary()
const { scenario, addUnit } = await import('../helpers/scenario.mjs')
const { applyBattleAction } = await import('../../src/game/battle/index.ts')
const { snapshots } = await import('../../scripts/ai-training/reinforcement/fullGames/episode.ts')
const { addStatus } = await import('../../src/game/battle/board/status.ts')
const { BATTLE_RULES } = await import('../../src/constants/battle/rules.ts')
const end = { type: 'end-turn' }
const attack = unit => ({ type: 'attack', attackerId: unit.instanceId, target: 'hero' })

function game(state) {
  const history = snapshots()
  const turns = []
  let current = state

  function move(action) {
    const before = current
    current = observeTransition(history.capture, () => applyBattleAction(before, before.active, action))
    history.observe(before, before.active)
    turns.push(history.prepare(before, current))
    return current
  }

  function labels() {
    assert.ok(current.result)
    return turns.map(prepare => prepare(current.result.winner, current.turn))
  }

  return { move, labels, field: key => history.fields().indexOf(key) }
}

test('공격 직후, 내 턴 종료, 상대 공격 이후 내 턴을 같은 관점에서 비교한다', () => {
  const state = scenario('emp-guard')
  const a = addUnit(state, 0, 'emp-recruit')
  const b = addUnit(state, 0, 'emp-guard')
  const enemy = addUnit(state, 1, 'emp-guard')
  const g = game(state)
  g.move(attack(a))
  g.move(attack(b))
  g.move(end)
  g.move(attack(enemy))
  g.move(end)
  g.move({ type: 'surrender' })
  const rows = g.labels()
  const first = rows[0].frames
  assert.deepEqual(first.map(v => v[g.field('enemy.heroHealth')]), [-a.attack, -a.attack - b.attack, -a.attack - b.attack])
  assert.deepEqual(first.map(v => v[g.field('own.heroHealth')]), [0, 0, -enemy.attack])
  assert.equal(rows[0].final, 'loss')
  assert.equal(rows[3].final, 'win')
  assert.equal(rows[3].frames[2], 'win')
  assert.deepEqual(rows[5].frames, ['loss', 'loss', 'loss'])
})

test('상대 턴 시작 탈진은 내 턴 종료 이후의 승리로 분류한다', () => {
  const state = scenario('emp-guard')
  state.players[1].health = 1
  state.players[1].deck = []
  const g = game(state)
  g.move(end)
  const [row] = g.labels()
  assert.equal(row.frames[0][g.field('enemy.heroHealth')], 0)
  assert.deepEqual(row.frames[0], row.frames[1])
  assert.equal(row.frames[2], 'win')
  assert.equal(row.final, 'win')
})

test('다음 내 턴의 드로우와 상태 효과는 반영하되 첫 선택의 결과는 포함하지 않는다', () => {
  const state = scenario('emp-guard')
  const a = addUnit(state, 0, 'emp-guard')
  addStatus(state.players[0].statuses, 'poison', 1, 1, 2)
  const g = game(state)
  g.move(end)
  g.move(end)
  g.move(attack(a))
  g.move({ type: 'surrender' })
  const [row] = g.labels()
  assert.equal(row.frames[2][g.field('own.heroHealth')], -2)
  assert.equal(row.frames[2][g.field('enemy.heroHealth')], 0)
})

test('종결된 턴과 비공개 전장에는 관측값 0을 만들지 않는다', () => {
  const state = scenario('emp-guard')
  const unit = addUnit(state, 1, 'emp-guard')
  unit.concealedCost = 2
  const g = game(state)
  g.move(end)
  g.move({ type: 'surrender' })
  const [first] = g.labels()
  assert.equal(first.frames[0][g.field('enemy.health')], null)
  assert.equal(first.frames[0][g.field('enemy.units')], 0)
  const limit = scenario('emp-guard')
  limit.turn = BATTLE_RULES.TURN_LIMIT
  const h = game(limit)
  h.move(end)
  assert.deepEqual(h.labels()[0], { frames: ['draw', 'draw', 'draw'], final: 'draw' })
})
