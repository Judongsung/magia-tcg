import assert from 'node:assert/strict'
import test from 'node:test'
import { remainingBoardAttack } from '../../src/game/ai/tempo.ts'
import { TEMPO_PART, trialEvaluator } from '../../scripts/ai-simulation/matches/match.ts'
import { evaluatePosition } from '../../src/game/ai/evaluate.ts'
import { planningPosition } from '../../src/game/ai/planning.ts'
import { strategyFor } from '../../src/game/ai/strategy.ts'
import { addUnit, scenario } from '../helpers/scenario.mjs'

test('같은 손패·하수인 수에서 한 번의 교환으로 제거 가능한 공격력만 할인한다', () => {
  const state = scenario('emp-recruit')
  const fragile = addUnit(state, 0, 'emp-recruit')
  const durable = addUnit(state, 0, 'emp-recruit')
  const enemy = addUnit(state, 1, 'emp-recruit')
  const profile = strategyFor('deck-empire')

  Object.assign(fragile, { attack: 5, health: 2 })
  Object.assign(durable, { attack: 2, health: 5 })
  enemy.attack = 3
  assert.equal(remainingBoardAttack(state, 0), 2)
  const weighted = { ...profile, tempo: 0.25 }
  const baseline = evaluatePosition(state, 0, profile)

  assert.ok(Math.abs(trialEvaluator(TEMPO_PART.ATTACK)(state, 0, weighted) - baseline - 7 * 0.25) < 1e-10)
  assert.ok(Math.abs(trialEvaluator(TEMPO_PART.LOSS)(state, 0, weighted) - baseline + 5 * 0.25) < 1e-10)
  assert.ok(Math.abs(evaluatePosition(state, 0, weighted) - baseline - 2 * 0.25) < 1e-10)
  assert.equal(evaluatePosition(state, 0, { ...profile, tempo: 0 }), evaluatePosition(state, 0, profile))
  assert.equal(evaluatePosition(state, 0, { ...profile, tempo: 0.5 }), evaluatePosition(state, 0, profile) + 1)

  fragile.tags.push('shield')
  assert.equal(remainingBoardAttack(state, 0), 7)
  state.players[0].mana = 0
  assert.equal(remainingBoardAttack(state, 0), 7)
  durable.health = 1
  assert.equal(remainingBoardAttack(state, 0), 5)
})

test('상대 하수인의 숨은 정체가 달라져도 같은 공개 비용으로 템포를 평가한다', () => {
  const state = scenario('emp-recruit')
  const own = addUnit(state, 0, 'emp-recruit')
  const hidden = addUnit(state, 1, 'principia-infi-forbidden-tome')

  Object.assign(own, { attack: 5, health: 4 })
  hidden.concealedCost = 6
  const before = remainingBoardAttack(planningPosition(state, 0).view, 0)

  Object.assign(hidden, { cardId: 'principia-guardian-heracles', attack: 10 })
  assert.equal(remainingBoardAttack(planningPosition(state, 0).view, 0), before)
})
