import assert from 'node:assert/strict'
import test from 'node:test'
import { applyBattleAction } from '../../src/game/battle/index.ts'
import { policyActions } from '../../scripts/ai-training/policy/actions.ts'
import { ATTACK_COLUMNS, entityInputs } from '../../scripts/ai-training/policy/entities.ts'
import { futureLabels, TARGETS } from '../../scripts/ai-training/reinforcement/future/targets.ts'
import { scenario, addUnit } from '../helpers/scenario.mjs'

const end = { type: 'end-turn' }
const entry = (state, step, action, owner = state.active) => ({ owner, turn: state.turn, step, action, matchId: 1 })
function zones(state) {
  const owner = state.active
  return entityInputs(state, owner, policyActions(state, owner).candidates, ATTACK_COLUMNS, true).entities.zones
}

test('실제 출전 직전과 종료 직전의 판단에 같은 상대 턴을 연결하고 각자의 변화량을 계산한다', () => {
  let state = scenario('emp-recruit')
  const attacker = addUnit(state, 1, 'emp-guard')
  const labels = futureLabels()
  const before = zones(state)
  const summon = policyActions(state, 0).candidates.find(c => c.action.type === 'summon').action
  labels.observe(state, entry(state, 1, summon), before)
  state = applyBattleAction(state, 0, summon)
  const after = zones(state)
  labels.observe(state, entry(state, 2, end), after)
  state = applyBattleAction(state, 0, end)
  const attack = { type: 'attack', attackerId: attacker.instanceId, target: summon.instanceId }
  labels.observe(state, entry(state, 3, attack), zones(state))
  state = applyBattleAction(state, 1, attack)
  labels.observe(state, entry(state, 4, end))
  state = applyBattleAction(state, 1, end)
  labels.observe(state, entry(state, 5, end))
  const targets = labels.finish(1)
  assert.deepEqual([...targets.keys()], [1, 2, 3])
  for (const step of [1, 2]) {
    const result = targets.get(step)
    assert.equal(result.terminal, null)
    assert.equal(TARGETS.replies[result.first], 'attack')
    assert.deepEqual(result.events, [0, 1, 0])
    const token = step === 1 ? before[2][0] : after[0][summon.slot + 1]
    const unit = result.units.find(u => u[0] === token)
    assert.equal(unit[1 + TARGETS.units.indexOf('onBoard')], 0)
    assert.equal(unit[1 + TARGETS.units.indexOf('toGraveyard')], 1)
    assert.equal(unit.length, TARGETS.units.length + 1)
    assert.equal(result.resources[TARGETS.resources.indexOf('units')], step === 1 ? 0 : -1)
  }
  assert.deepEqual(targets.get(3), { terminal: 1 })
})

test('턴 중 선택권 이전과 턴 시작시 배치 대기는 일반 응수나 다음 턴 시작으로 세지 않는다', () => {
  const s = scenario('emp-guard')
  const labels = futureLabels()
  const play = action => entry(s, 1, action)
  labels.observe(s, play(end), zones(s))
  const placement = { type: 'place-summon', slot: 0 }
  s.pendingSummon = {}
  labels.observe(s, entry(s, 2, placement, 1))
  s.active = 1
  s.turn++
  labels.observe(s, entry(s, 3, placement))
  s.pendingSummon = null
  labels.observe(s, entry(s, 4, { type: 'cast', instanceId: 123 }))
  labels.observe(s, entry(s, 5, { type: 'attack', attackerId: 23, target: 'hero' }))
  s.active = 0
  s.turn++
  s.pendingChoice = {}
  labels.observe(s, entry(s, 6, { type: 'select-effect', choices: {} }))
  s.players[0].health -= 3
  s.pendingChoice = null
  labels.observe(s, entry(s, 7, end))
  const result = labels.finish(null).get(1)
  assert.equal(TARGETS.replies[result.first], 'cast')
  assert.deepEqual(result.events, [1, 0, 1])
  assert.equal(result.resources[TARGETS.resources.indexOf('health')], -3)
})

test('다음 내 턴 시작 탈진은 포함하고 그 뒤의 피해나 상대 비공개 패의 정체는 제외한다', () => {
  function run(id) {
    let s = scenario('emp-guard')
    s.players[0].deck = []
    s.players[1].hand = [{ cardId: id, instanceId: s.nextInstanceId++ }]
    const labels = futureLabels()
    labels.observe(s, entry(s, 1, end), zones(s))
    s = applyBattleAction(s, 0, end)
    labels.observe(s, entry(s, 2, end))
    s = applyBattleAction(s, 1, end)
    labels.observe(s, entry(s, 3, end))
    s.players[0].health -= 5

    return labels.finish(1).get(1)
  }
  const target = run('emp-guard')
  assert.deepEqual(target, run('emp-recruit'))
  assert.equal(TARGETS.replies[target.first], 'end-turn')
  assert.equal(target.resources[TARGETS.resources.indexOf('fatigueDamage')], 1)
  assert.equal(target.resources[TARGETS.resources.indexOf('health')], -1)
})

test('복귀 전에 종료된 경우 승패만 남기고 무승부도 다음 턴과 구별한다', () => {
  for (const [winner, value] of [[0, 1], [1, -1], [null, 0]]) {
    const s = scenario('emp-guard')
    const labels = futureLabels()
    labels.observe(s, entry(s, 1, end), zones(s))
    s.turn++
    s.active = 1
    labels.observe(s, entry(s, 2, end), zones(s))
    const rows = labels.finish(winner)
    assert.deepEqual(rows.get(1), { terminal: value })
    assert.deepEqual(rows.get(2), { terminal: value ? -value : 0 })
  }
})
