import assert from 'node:assert/strict'
import test from 'node:test'
import { BATTLE_ACTION, BATTLE_RULES } from '../../src/constants/battle/rules.ts'
import { EFFECT, EFFECT_TARGET } from '../../src/constants/cards/effects.ts'
import { nextBattleChoices } from '../../src/game/battle/actions.ts'
import { randomIndex } from '../../src/game/battle/random.ts'
import { automaticSelection } from '../../src/game/battle/resolution/autoChoice.ts'
import { selectionAt, selectionIndex } from '../../src/game/battle/resolution/choicePlan.ts'
import { effectSelections } from '../../src/game/battle/resolution/effectPlan.ts'
import { addUnit, scenario } from '../helpers/scenario.mjs'

test('대상 선택이 반복돼도 후속 계획을 공유하고 첫 후보와 제출한 조합을 조회한다', () => {
  const state = scenario('tower-spark')
  const source = state.players[0].hand[0]
  const targets = Array.from({ length: BATTLE_RULES.BOARD_SLOTS }, () => addUnit(state, 1, 'emp-recruit').instanceId)
  const effects = Array.from({ length: 24 }, (_, index) => ({
    type: EFFECT.DAMAGE, target: EFFECT_TARGET.CHOSEN_ENEMY_UNIT, targetKey: `target-${index}`, amount: 1,
  }))
  const plan = effectSelections(state, 0, source.instanceId, effects)
  const action = { type: BATTLE_ACTION.CAST, instanceId: source.instanceId }
  const group = { actions: [action], choices: plan }

  assert.equal(plan.count, BigInt(targets.length) ** BigInt(effects.length))
  assert.ok(plan.count > BigInt(Number.MAX_SAFE_INTEGER))
  for (let node = plan; node.branches.length; node = node.branches[0].next) {
    assert.equal(new Set(node.branches.map(branch => branch.next)).size, 1)
  }
  assert.deepEqual(nextBattleChoices(group, action, {}).options, targets.map(id => ['target-0', id]))
  assert.deepEqual(nextBattleChoices(group, action, { 'target-0': targets[1] }).options, targets.map(id => ['target-1', id]))

  const last = selectionAt(plan, plan.count - 1n)

  assert.ok(Object.values(last).every(id => id === targets.at(-1)))
  assert.deepEqual(nextBattleChoices(group, action, last), { options: [], complete: { ...action, choices: last } })
  assert.equal(selectionIndex(plan, last), plan.count - 1n)
  assert.equal(selectionIndex(plan, { ...last, 'target-0': source.instanceId }), undefined)
  assert.equal(selectionIndex(plan, { ...last, extra: targets[0] }), undefined)
})

test('완성 가능한 선택지만 남기고 불균등한 분기의 자동 선택 순서와 난수 소비를 보존한다', () => {
  const state = scenario('tower-spark')
  const source = state.players[0].hand[0]
  const enemies = Array.from({ length: 3 }, () => addUnit(state, 1, 'emp-recruit').instanceId)
  const effects = [{
    type: EFFECT.CHOOSE_ONE, choiceId: 'mode', options: [
      { id: 'blocked', effects: [{ type: EFFECT.DAMAGE, target: EFFECT_TARGET.CHOSEN_FRIENDLY_UNIT }] },
      { id: 'draw', effects: [{ type: EFFECT.DRAW }] },
      { id: 'damage', effects: [{ type: EFFECT.DAMAGE, target: EFFECT_TARGET.CHOSEN_ENEMY_UNIT, targetKey: 'victim' }] },
    ],
  }]
  const plan = effectSelections(state, 0, source.instanceId, effects)
  const action = { type: BATTLE_ACTION.CAST, instanceId: source.instanceId }
  const group = { actions: [action], choices: plan }
  const previousOrder = [{ mode: 'draw' }, ...enemies.map(victim => ({ mode: 'damage', victim }))]

  assert.deepEqual(nextBattleChoices(group, action, {}).options, [['mode', 'draw'], ['mode', 'damage']])
  assert.deepEqual(nextBattleChoices(group, action, { mode: 'damage' }).options, enemies.map(id => ['victim', id]))
  assert.deepEqual(nextBattleChoices(group, action, { mode: 'blocked' }), { options: [], complete: undefined })
  for (const randomState of [44, 25_000, 2_000_000_000, 0x1234abcd, 0xdeadbeef]) {
    const expected = { randomState }
    const actual = { randomState }
    const index = randomIndex(expected, previousOrder.length)

    assert.deepEqual(automaticSelection(actual, plan), previousOrder[index])
    assert.equal(actual.randomState, expected.randomState)
  }
})
