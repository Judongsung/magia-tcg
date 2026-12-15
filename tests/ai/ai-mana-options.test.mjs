import test from 'node:test'
import assert from 'node:assert/strict'
import { addUnit, scenario } from '../helpers/scenario.mjs'
import { applyBattleAction } from '../../src/game/battle/index.ts'
import { policyActions } from '../../scripts/ai-training/policy/actions.ts'
import { encodeCandidates, POLICY_VERSION, policyColumns, TURN_DAMAGE_VERSION } from '../../scripts/ai-training/policy/features.ts'
import { MANA_COLUMNS } from '../../scripts/ai-training/policy/manaOptions.ts'

function hold(state, cardId, data = {}) {
  const entry = { instanceId: state.nextInstanceId++, cardId, ...data }
  state.players[0].hand.push(entry)
  return entry.instanceId
}

function options(state, take = action => action.type === 'mana-token') {
  const { candidates } = policyActions(state, 0)
  const rows = encodeCandidates(state, 0, candidates)
  const old = encodeCandidates(state, 0, candidates, TURN_DAMAGE_VERSION)
  const width = policyColumns(POLICY_VERSION).length
  const previous = policyColumns(TURN_DAMAGE_VERSION).length

  for (const [i, { action }] of candidates.entries()) {
    assert.deepEqual(rows.slice(i * width, i * width + previous), old.slice(i * previous, (i + 1) * previous))
    if (take(action)) {
      const values = rows.subarray(i * width + previous, (i + 1) * width)
      return { action, ...Object.fromEntries(MANA_COLUMNS.map((key, k) => [key, values[k]])) }
    }
  }
  assert.fail('Missing resource action')
}

test('같은 비용의 하수인과 대상이 없는 주문을 구분하며 위치별로 중복 집계하지 않는다', () => {
  const state = scenario('system-second-mana')
  const own = state.players[0]
  own.mana = 1
  const guard = hold(state, 'emp-guard', { statModifiers: [{ attack: 1, health: 2 }] })
  const spell = hold(state, 'emp-bone-shattering')
  const before = structuredClone(state)
  const token = options(state)

  assert.deepEqual([token.netMana, token.newUnits, token.newAttack, token.newHealth, token.newTaunt], [1, 1, 3, 6, 1])
  assert.equal(token.newSpells, 0)
  assert.deepEqual(state, before)
  const after = applyBattleAction(state, 0, token.action)
  const { candidates } = policyActions(after, 0)
  assert.ok(candidates.some(c => c.action.instanceId === guard))
  assert.ok(!candidates.some(c => c.action.instanceId === spell))
  assert.equal(token.newPower, Number(candidates.some(c => c.action.type === 'hero-power')))

  for (let i = 0; i < own.board.length; i++) addUnit(state, 0, 'emp-recruit')
  const full = options(state)
  assert.equal(full.newUnits, 0)
  assert.equal(full.newSpells, 1)
})

test('마나를 얻어 낼 수 있는 하수인의 단독 강화와 키워드를 함께 반영한다', () => {
  const state = scenario('system-second-mana')
  state.players[0].mana = 4
  hold(state, 'emp-haran')
  const token = options(state)
  const after = applyBattleAction(state, 0, token.action)
  const play = policyActions(after, 0).candidates.find(c => c.action.type === 'summon')
  const unit = applyBattleAction(after, 0, play.action).players[0].board.find(Boolean)
  assert.deepEqual([token.newAttack, token.newHealth, token.newTaunt],
    [unit.attack, unit.health, Number(unit.tags.includes('taunt'))])
  addUnit(state, 0, 'emp-recruit')
  const together = options(state)
  assert.deepEqual([together.newAttack, together.newHealth, together.newTaunt], [1, 1, 0])
})

test('손의 현재 비용, 일회성 할인, 이미 사용한 영웅 능력과 마나 상한을 반영한다', () => {
  const state = scenario('system-second-mana')
  const own = state.players[0]
  own.mana = 1
  own.powerUsed = true
  hold(state, 'emp-rider', { nextUseCostReduction: 1 })
  hold(state, 'emp-guard', { costAdjustment: -1 })
  const result = options(state)
  assert.deepEqual([result.newUnits, result.newImmediate, result.newTaunt, result.newPower], [1, 1, 0, 0])
  own.mana = 10
  const capped = options(state)
  assert.ok(MANA_COLUMNS.every(key => capped[key] === 0))
})

test('서로 다른 두 카드가 함께 지불 가능한지 구분하고 단일 카드를 두 번 쓰지 않는다', () => {
  const state = scenario('system-second-mana')
  state.players[0].mana = 1
  state.players[0].powerUsed = true
  hold(state, 'emp-recruit')
  assert.equal(options(state).newCostPair, 0)
  hold(state, 'emp-recruit')
  assert.equal(options(state).newCostPair, 1)
  const other = options(state, action => action.type === 'summon')
  assert.ok(MANA_COLUMNS.every(key => other[key] === 0))
})

test('다른 효과가 손패를 바꿀 때는 추가 사용 가능성을 추정하지 않는다', () => {
  const state = scenario('krapadila-flame-awakening')
  state.players[0].mana = 1
  hold(state, 'emp-guard')
  const recruit = hold(state, 'emp-recruit')
  const cast = options(state, a => a.type === 'cast' && Object.values(a.choices).includes(recruit))
  assert.ok(MANA_COLUMNS.every(key => cast[key] === 0))
})

test('일반 주문도 지불한 비용을 뺀 뒤 마나가 늘면 새로 낼 하수인을 인식한다', () => {
  const spell = { id: 'test-mana', type: 'spell', tags: [], cost: 1,
    effects: [{ trigger: 'onPlay', type: 'changeMana', amount: 2 }] }
  const state = scenario(spell.id, undefined, [spell])
  state.players[0].mana = 1
  const unit = hold(state, 'emp-guard')
  const result = options(state, a => a.type === 'cast')
  const after = applyBattleAction(state, 0, result.action)
  assert.equal(result.netMana, 1)
  assert.equal(result.newUnits, 1)
  assert.ok(policyActions(after, 0).candidates.some(c => c.action.instanceId === unit))
})
