import assert from 'node:assert/strict'
import test from 'node:test'
import { CARD_ZONE, EFFECT, EFFECT_TARGET, TRIGGER } from '../../src/constants/cards/effects.ts'
import { COMBAT_TAGS } from '../../src/constants/battle/rules.ts'
import { planningPosition } from '../../src/game/ai/planning.ts'
import { remainingBoardAttack } from '../../src/game/ai/tempo.ts'
import { moveCard } from '../../src/game/battle/board/zones.ts'
import { resolveAttack } from '../../src/game/battle/combat/combat.ts'
import { applyBattleAction, legalBattleActions, previewBattleAction } from '../../src/game/battle/index.ts'
import { runEffects } from '../../src/game/battle/resolution/runEffects.ts'
import { addUnit, scenario } from '../helpers/scenario.mjs'
import { pass, play } from '../helpers/actions.mjs'

const protectorCard = {
  id: 'test-protector', type: 'unit', faction: 'empire', cost: 2, attack: 2, health: 4, tags: [COMBAT_TAGS.STEALTH],
  effects: [
    { type: EFFECT.REDIRECT_ATTACK, trigger: TRIGGER.PLAY, target: EFFECT_TARGET.OTHER_FRIENDLY_UNIT },
    { type: EFFECT.BUFF, trigger: TRIGGER.ATTACK_TARGETED, target: EFFECT_TARGET.SELF, attack: 1, health: 0 },
  ],
}

function prepareProtection() {
  const state = scenario(protectorCard.id, undefined, [protectorCard])
  const protectedUnit = addUnit(state, 0, 'emp-guard', [COMBAT_TAGS.TAUNT])
  const protectorId = state.players[0].hand[0].instanceId
  const next = play(state, protectorId, 2)

  assert.equal(next.players[0].board[0].attackProtectorId, protectorId)

  return { state: next, protectedId: protectedUnit.instanceId, protectorId }
}

test('AI는 보호받는 8/1 도발 하수인의 공격력을 교환 손실로 계산하지 않는다', () => {
  const state = scenario(protectorCard.id, undefined, [protectorCard])
  const ally = addUnit(state, 0, 'emp-recruit', [COMBAT_TAGS.TAUNT])
  ally.attack = 8
  ally.health = 1
  addUnit(state, 1, 'emp-guard')

  assert.equal(remainingBoardAttack(state, 0), 0)
  const protectedState = play(state, state.players[0].hand[0].instanceId, 2)
  assert.equal(remainingBoardAttack(protectedState, 0), 10)

  protectedState.players[0].board[2].health = 2
  assert.equal(remainingBoardAttack(protectedState, 0), 8)
})

test('출전으로 보호할 아군이 없어도 자신을 지정하지 않고 소환한다', () => {
  const state = scenario(protectorCard.id, undefined, [protectorCard])
  const next = play(state)

  assert.equal(next.players[0].board[0].cardId, protectorCard.id)
  assert.equal(next.players[0].board[0].attackProtectorId, undefined)
  assert.equal(next.pendingChoice, null)
})

test('공격, 반격, 학살과 공격받을 때 효과가 보호자를 기준으로 한 번 처리된다', () => {
  const { state, protectedId, protectorId } = prepareProtection()
  state.players[0].board[2].attackProtectorId = protectedId
  state.players[1].hand = [{ cardId: 'neutral-missile', instanceId: state.nextInstanceId++ }]
  const adjacent = addUnit(state, 0, 'emp-guard')
  const attacker = addUnit(state, 1, 'emp-guard', [COMBAT_TAGS.CLEAVE])
  const ready = pass(state)
  ready.players[1].mana = 10
  ready.deferOpponentChoices = true
  const attack = { type: 'attack', attackerId: attacker.instanceId, target: protectedId }
  const actions = legalBattleActions(ready, 1).filter(action => action.type === 'attack')
  assert.deepEqual(actions, [attack])

  const plan = planningPosition(ready, 1)
  const preview = previewBattleAction(plan.view, 1, plan.simulationSeed, attack)
  const result = applyBattleAction(ready, 1, attack)
  const spell = legalBattleActions(ready, 1).find(action => action.type === 'cast' && Object.values(action.choices ?? {}).includes(protectedId))
  assert.ok(spell)
  const spellResult = applyBattleAction(ready, 1, spell)

  for (const next of [preview, result]) {
    const [protectedUnit, neighbor, protector] = next.players[0].board

    assert.deepEqual([protectedUnit.health, neighbor.instanceId, neighbor.health, protector.attack, protector.health], [4, adjacent.instanceId, 2, 3, 2])
    assert.equal(next.players[1].board[0].health, 1)
    assert.equal(next.history.findLast(entry => entry.kind === 'attack').target, protectorId)
  }
  assert.equal(ready.players[0].board[2].health, 4)
  assert.deepEqual(spellResult.players[0].board.slice(0, 3).map(unit => unit.health), [2, 4, 4])
})

test('임시 유폐에서 보호자가 돌아오거나 새 보호자가 전장을 떠나도 이전 보호는 복구되지 않는다', () => {
  const { state, protectedId, protectorId } = prepareProtection()
  const secondId = state.nextInstanceId++
  state.players[0].hand.push({ cardId: protectorCard.id, instanceId: secondId })
  const replaced = play(state, secondId, 3)
  assert.equal(replaced.players[0].board[0].attackProtectorId, secondId)

  for (const [battle, id] of [[state, protectorId], [replaced, secondId]]) {
    const attacker = addUnit(battle, 1, 'emp-guard')
    assert.ok(moveCard(battle, 1, id, { to: CARD_ZONE.EXILE, temporaryExile: true }))
    assert.equal(battle.players[0].board[0].attackProtectorId, undefined)
    const returned = pass(pass(battle))
    assert.ok(returned.players[0].board.some(unit => unit?.instanceId === id))
    const result = applyBattleAction(pass(returned), 1, { type: 'attack', attackerId: attacker.instanceId, target: protectedId })

    assert.equal(result.history.findLast(entry => entry.kind === 'attack').target, protectedId)
    assert.equal(result.players[0].board[0].health, 2)
  }
})

test('아군 강제 공격에서 보호자 스스로를 공격 대상으로 바꾸지 않는다', () => {
  const { state, protectedId, protectorId } = prepareProtection()
  resolveAttack(state, 0, protectorId, protectedId, 0)
  runEffects(state)

  assert.equal(state.history.findLast(entry => entry.kind === 'attack').target, protectedId)
  assert.equal(state.players[0].board[0].health, 2)
  assert.equal(state.players[0].board[2].health, 2)
})
