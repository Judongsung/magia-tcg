import assert from 'node:assert/strict'
import test from 'node:test'
import { BATTLE_HOOK } from '../src/constants/battle/hooks.ts'
import { EFFECT, EFFECT_TARGET, CARD_ZONE } from '../src/constants/cards/effects.ts'
import { cardsById, registerBattleTestCard } from '../src/data/cards/index.ts'
import { createCardDraft, draftCardDefinition } from '../src/data/workshop/cardDraft.ts'
import { newRule } from '../src/data/workshop/effects/effectDraft.ts'
import { placeUnit } from '../src/game/battle/board/board.ts'
import { publishCardPlayed, deathDestination } from '../src/game/battle/hooks.ts'
import { effectiveCardCost } from '../src/game/battle/cardCost.ts'
import { leaveBoard, moveCard, returnExiles } from '../src/game/battle/board/zones.ts'
import { runEffects } from '../src/game/battle/resolution/runEffects.ts'
import { applyBattleAction, legalBattleActions } from '../src/game/battle/index.ts'
import { createTestBattle, TEST_BATTLE_DECKS } from '../src/game/battle/testBattle.ts'

test('임시 유폐와 복귀 시 하수인 규칙을 해제·재등록하고 장비 할인은 해제된다', () => {
  const state = createTestBattle(TEST_BATTLE_DECKS)
  const spell = cardsById.get('association-field-order')
  const cost = board => effectiveCardCost({ cardId: spell.id, instanceId: 0 }, spell, board, 0)
  const initial = cost(state)
  const miriam = { cardId: 'tower-miriam', instanceId: state.nextInstanceId++ }
  const stone = { cardId: 'tower-catalyst-stone', instanceId: state.nextInstanceId++ }

  placeUnit(state, 0, 0, miriam)
  state.players[0].hand.push(stone)
  const attach = legalBattleActions(state, 0).find(action => action.instanceId === stone.instanceId && action.choices.host === miriam.instanceId)
  const equipped = applyBattleAction(state, 0, attach)

  assert.equal(cost(equipped), initial - 2)
  moveCard(equipped, 0, miriam.instanceId, { type: EFFECT.EXILE, to: CARD_ZONE.EXILE, temporaryExile: true })
  assert.equal(cost(equipped), initial)
  equipped.turn = equipped.players[0].exile.find(entry => entry.instanceId === miriam.instanceId).returnTurn
  returnExiles(equipped, 0)
  assert.equal(cost(equipped), initial - 1)
})

test('확정한 발동은 이탈 후에도 해결되고 다음 주문부터는 남은 구독자만 반응한다', () => {
  const rule = { ...newRule(EFFECT.DAMAGE, BATTLE_HOOK.CARD_PLAYED), target: EFFECT_TARGET.ENEMY_HERO }
  const card = draftCardDefinition({ ...createCardDraft(), abilities: [{ id: 'reaction', kind: 'continuous', rule }] })
  const unregister = registerBattleTestCard(card)

  try {
    const state = createTestBattle(TEST_BATTLE_DECKS)
    const health = state.players[1].health
    const entries = [4, 0].map(slot => {
      const entry = { instanceId: state.nextInstanceId++, cardId: card.id }
      placeUnit(state, 0, slot, entry)

      return entry
    })

    publishCardPlayed(state, 0, { cardId: 'emp-volley', instanceId: state.nextInstanceId++ })
    assert.deepEqual(state.events.filter(step => step.trigger === BATTLE_HOOK.CARD_PLAYED).map(step => step.source.instanceId),
      entries.map(entry => entry.instanceId).reverse())
    const clone = structuredClone(state)

    moveCard(clone, 0, entries[0].instanceId, { type: EFFECT.MOVE_CARD, to: CARD_ZONE.HAND })
    runEffects(clone)
    assert.equal(clone.players[1].health, health - 2)
    publishCardPlayed(clone, 0, { cardId: 'emp-volley', instanceId: clone.nextInstanceId++ })
    runEffects(clone)
    assert.equal(clone.players[1].health, health - 3)
    runEffects(state)
    publishCardPlayed(state, 0, { cardId: 'emp-volley', instanceId: state.nextInstanceId++ })
    runEffects(state)
    assert.equal(state.players[1].health, health - 4)
  } finally {
    unregister()
  }
})

test('카드 사용 반응은 네 종류를 한 번씩 세고 지정한 종류·자기 출전·영웅 능력을 구분한다', t => {
  const watcher = { ...cardsById.get('emp-recruit'), id: 'test-card-play-watcher', cost: 0, effects: [
    { trigger: BATTLE_HOOK.CARD_PLAYED, type: 'damage', target: 'enemyHero', amount: 1 },
    { trigger: BATTLE_HOOK.CARD_PLAYED, playedCardType: 'equipment', type: 'damage', target: 'enemyHero', amount: 2 },
  ] }
  t.after(registerBattleTestCard(watcher))
  const setup = createTestBattle(TEST_BATTLE_DECKS)

  function play(state, cardId) {
    const entry = { cardId, instanceId: state.nextInstanceId++ }

    state.players[0].hand.push(entry)
    const action = legalBattleActions(state, 0).find(candidate => candidate.instanceId === entry.instanceId)

    return applyBattleAction(state, 0, action)
  }

  const ready = play(setup, watcher.id)
  const health = setup.players[1].health

  assert.equal(ready.players[1].health, health)
  for (const [cardId, damage] of [['emp-recruit', 1], ['npc-iron-mountain-mana-supply', 1],
    ['npc-iron-mountain-phase-1', 1], ['tower-catalyst-stone', 3]]) {
    const next = play(structuredClone(ready), cardId)

    assert.equal(next.players[1].health, health - damage, cardId)
  }
  const power = legalBattleActions(ready, 0).find(action => action.type === 'hero-power')

  assert.equal(applyBattleAction(ready, 0, power).players[1].health, health)
})

test('변신은 같은 인스턴스의 이전 사망 대체를 해제하고 새 비용 규칙을 등록한다', () => {
  const rule = newRule(EFFECT.TRANSFORM_SELF_INTO_TARGET)
  const card = draftCardDefinition({ ...createCardDraft(), abilities: [
    { id: 'copy', kind: 'triggered', rule },
    { id: 'exile', kind: 'replacement', destination: CARD_ZONE.EXILE },
  ] })
  const unregister = registerBattleTestCard(card)

  try {
    const state = createTestBattle(TEST_BATTLE_DECKS)
    const spell = cardsById.get('association-field-order')
    const entry = { cardId: card.id, instanceId: state.nextInstanceId++ }
    const miriam = { cardId: 'tower-miriam', instanceId: state.nextInstanceId++ }
    const cost = board => effectiveCardCost({ ...entry, cardId: spell.id }, spell, board, 0)

    placeUnit(state, 1, 0, miriam)
    state.players[0].hand.push(entry)
    const play = legalBattleActions(state, 0).find(action => action.instanceId === entry.instanceId && action.choices?.[rule.targetKey] === miriam.instanceId)
    const result = applyBattleAction(state, 0, play)

    assert.equal(result.players[0].board[play.slot].cardId, miriam.cardId)
    assert.equal(deathDestination(result, entry.instanceId), CARD_ZONE.GRAVEYARD)
    assert.equal(cost(result), cost(state) - 1)
    const oldSnapshot = JSON.parse(JSON.stringify(result))
    delete oldSnapshot.hooks
    assert.equal(cost(oldSnapshot), cost(result))
    leaveBoard(oldSnapshot, 0, play.slot)
    assert.equal(cost(oldSnapshot), cost(state))
  } finally {
    unregister()
  }
})
