import assert from 'node:assert/strict'
import test from 'node:test'
import { byStart, SCREEN, screenCandidate } from '../../scripts/ai-analysis/paired.ts'
import { actionKind, decisionContext } from '../../scripts/ai-analysis/position.ts'
import { addUnit, scenario } from '../helpers/scenario.mjs'

function row(seed, first, before, after, owner = 1) {
  return { seed, first, before, after, owner, startingPlayer: first ? owner : 1 - owner,
    opponent: 'beam', tier: 'a', deckIds: ['one', 'two'], branch: before === after ? null : {} }
}

test('같은 대진에서 선공을 더 이겨도 후공 승점이 떨어지면 후속 후보로 선정하지 않는다', () => {
  const rows = [row(1, true, 0, 1), row(1, false, 1, 0), row(2, false, 0, 0, 0), row(2, true, 0, 1, 0)]
  const starts = byStart(rows)

  assert.equal(starts.first.gain, 2)
  assert.equal(starts.second.drop, 1)
  assert.equal(starts.second.delta, -.5)
  assert.deepEqual(starts.gap, { before: -.5, after: 1, delta: 1.5, interval: [1, 2] })
  assert.equal(screenCandidate(starts, 0), SCREEN.SECOND_DROP)
})

test('시드·덱·좌석·상대·교체 구간이 일치해야 선후공을 짝지을 수 있다', () => {
  const first = row(1, true, 0, 1)
  const second = row(1, false, 0, 1)

  for (const patch of [{ seed: 2 }, { owner: 0, startingPlayer: 1 }, { tier: 'b' },
    { deckIds: ['two', 'one'] }, { opponent: 'other' }, { startingPlayer: 1 }]) {
    assert.equal(byStart([first, { ...second, ...patch }]), null)
  }
  assert.equal(screenCandidate(byStart([first, second, second]), 0), SCREEN.UNPAIRED)
  assert.equal(byStart([]), null)
})

test('무승부는 반 점이며 선후공 공통의 승점 변동은 격차를 바꾸지 않는다', () => {
  const starts = byStart([row(1, true, 0, .5), row(1, false, .5, 1), row(2, true, 1, 1), row(2, false, 1, 1)])

  assert.equal(starts.second.delta, .25)
  assert.deepEqual(starts.gap.interval, [0, 0])
  assert.equal(screenCandidate(starts, 0), SCREEN.CANDIDATE)
  assert.equal(screenCandidate(starts, 1), SCREEN.TACTIC_LOSS)
  assert.equal(screenCandidate(byStart([row(1, true, 0, 0), row(1, false, 1, 1)]), 0), SCREEN.NO_GAIN)
})

test('전장 우위는 판단자 관점에서 계산하고 정체불명 적의 실제 스탯을 노출하지 않는다', () => {
  const state = scenario('emp-recruit')
  const own = addUnit(state, 1, 'emp-recruit')
  const enemy = addUnit(state, 0, 'emp-recruit')
  own.attack = own.health = 3
  enemy.attack = enemy.health = 9
  state.players[1].hand = [{ instanceId: state.nextInstanceId++, cardId: 'system-second-mana' }]
  state.turn = 4
  assert.equal(decisionContext(state, 1).board, 'behind')
  assert.equal(decisionContext(state, 0).board, 'ahead')
  enemy.concealedCost = 2
  const context = decisionContext(state, 1)
  assert.equal(context.board, 'ahead')
  assert.equal(context.attack, 1)
  assert.equal(context.token, true)
  assert.equal(context.round, 2)
  assert.equal(enemy.attack, 9)
  assert.equal(actionKind({ type: 'attack', target: 'hero' }), 'attack-hero')
  assert.equal(actionKind({ type: 'attack', target: 3 }), 'attack-unit')
})
