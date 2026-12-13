import assert from 'node:assert/strict'
import test from 'node:test'
import { applyBattleAction, legalBattleActions } from '../../src/game/battle/index.ts'
import { hasReadyConditionalPlayEffect } from '../../src/game/battle/resolution/effectPlan.ts'
import { cardsById, registerBattleTestCard } from '../../src/game/cards/registry.ts'
import { addUnit, scenario } from '../helpers/scenario.mjs'

function playUnit(state) {
  const action = legalBattleActions(state, 0).find(action => action.type === 'summon')
  return applyBattleAction(state, 0, action)
}

function conditionalEffectReady(state) {
  const { cardId, instanceId } = state.players[0].hand[0]
  return hasReadyConditionalPlayEffect(state, 0, cardsById.get(cardId), instanceId)
}

test('출전 효과 표시는 배치 전 조건과 현재 선택 가능한 대상을 확인한다', () => {
  const duelist = scenario('emp-haran-retainer')
  assert.equal(conditionalEffectReady(duelist), true)
  addUnit(duelist, 0, 'emp-recruit')
  assert.equal(conditionalEffectReady(duelist), false)

  const adept = scenario('emp-needle-adept')
  adept.players[0].stats.attacksThisTurn = 1
  assert.equal(conditionalEffectReady(adept), false)
  addUnit(adept, 1, 'emp-recruit', ['stealth'])
  assert.equal(conditionalEffectReady(adept), false)
  addUnit(adept, 1, 'emp-recruit')
  assert.equal(conditionalEffectReady(adept), true)

  assert.equal(conditionalEffectReady(scenario('emp-guard')), false)
})

test('출전 소환의 조건이 맞아도 출전 뒤 빈칸이 부족하면 효과를 표시하지 않는다', () => {
  const state = scenario('bloodline-kastunova-elder')
  state.players[0].health = state.players[0].maxHealth - 10
  assert.equal(conditionalEffectReady(state), true)
  state.players[0].health++
  assert.equal(conditionalEffectReady(state), false)
  state.players[0].health--
  assert.equal(conditionalEffectReady(state), true)

  for (let slot = 1; slot < state.players[0].board.length; slot++) addUnit(state, 0, 'emp-recruit')

  assert.ok(legalBattleActions(state, 0).some(action => action.type === 'summon'))
  assert.equal(conditionalEffectReady(state), false)
})

test('비바람의 도전자와 외길의 수련자는 손에서 낼 때 빈 전장이었는지 확인한다', () => {
  for (const [allies, enemies, attack, health] of [[0, 0, 4, 4], [0, 1, 5, 5], [0, 2, 4, 4], [1, 1, 3, 3]]) {
    const state = scenario('emp-haran-retainer')
    for (let i = 0; i < allies; i++) addUnit(state, 0, 'emp-recruit')
    for (let i = 0; i < enemies; i++) addUnit(state, 1, 'emp-recruit')

    const unit = playUnit(state).players[0].board.find(unit => unit?.cardId === 'emp-haran-retainer')
    assert.deepEqual([unit.attack, unit.health], [attack, health])
  }
  for (const occupied of [false, true]) {
    const state = scenario('emp-haran-page')
    if (occupied) addUnit(state, 0, 'emp-recruit')

    assert.equal(playUnit(state).players[0].hand.length, occupied ? 0 : 1)
  }
})

test('협회 2급 해결사는 출전 전의 사용 횟수로 회복과 보호막을 함께 판정한다', () => {
  for (const count of [4, 5]) {
    const state = scenario('association-lifetime-member')
    state.players[0].stats.associationCardsPlayed = count
    state.players[0].health = 20

    const player = playUnit(state).players[0]
    assert.equal(player.stats.associationCardsPlayed, count + 1)
    assert.equal(player.health, count === 5 ? 25 : 20)
    assert.equal(player.board[0].tags.includes('shield'), count === 5)
  }
})

test('카드 선택을 기다리는 출전은 배치 전 손패 조건을 보존하고 강화 시점의 아군에 자신을 포함한다', t => {
  const card = { ...cardsById.get('neutral-kaladin'), id: 'test-committed-unit-buff' }
  const buff = { type: 'buff', target: 'allFriendlyUnits', attack: 1, health: 1,
    conditions: [{ type: 'handCard', filter: { cardId: card.id } }] }
  card.effects = [card.effects[0], { ...buff, trigger: 'onPlay' }]
  t.after(registerBattleTestCard(card))
  const state = scenario(card.id)
  const recruit = addUnit(state, 0, 'emp-recruit')
  const pending = playUnit(state)

  assert.ok(pending.pendingChoice)
  const choice = legalBattleActions(pending, 0).find(action => action.type === 'select-effect')
  const player = applyBattleAction(pending, 0, choice).players[0]
  assert.equal(player.board[0].attack, recruit.attack + 1)
  assert.equal(player.board[1].attack, card.attack + 1)
})
