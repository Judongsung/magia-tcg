import assert from 'node:assert/strict'
import test from 'node:test'
import { BATTLE_RULES } from '../../src/constants/battle/rules.ts'
import { cardsById } from '../../src/data/cards/index.ts'
import { parseCatalogSource } from '../../src/data/developmentCatalog.ts'
import { createCardDraft, draftCardDefinition } from '../../src/data/workshop/cardDraft.ts'
import { draftPreview } from '../../src/data/workshop/effects/effectCopy.ts'
import { parseWorkshopCard } from '../../src/data/workshop/savedCards.ts'
import { getGameText } from '../../src/locales/index.ts'
import { applyBattleAction, legalBattleActions, previewBattleAction } from '../../src/game/battle/index.ts'
import { place, play } from '../helpers/actions.mjs'
import { addUnit, scenario } from '../helpers/scenario.mjs'

const draw = { type: 'draw', amount: 1 }
const chain = { type: 'drawnCard', filter: { type: 'unit', maxCost: 3 } }
const damage = { type: 'damage', amount: 1, target: 'enemyHero' }

function draft(rule) {
  return { ...createCardDraft(), name: '반복', type: 'spell',
    abilities: [{ kind: 'triggered', id: 'loop', rule: { trigger: 'onPlay', type: 'repeat', ...rule } }] }
}

function setup(rule, deck = [], extra = [], before = []) {
  const card = draftCardDefinition(parseWorkshopCard(draft(rule)))
  card.effects.unshift(...before)
  const state = scenario(card.id, undefined, [card, ...extra])
  state.players[0].deck = deck.toReversed().map(cardId => ({ cardId, instanceId: state.nextInstanceId++ }))

  return state
}

test('총동원령은 3마나로 비용 3 이하 하수인을 연속해서 뽑고 다음 주문에서 멈춘다', () => {
  const cardId = 'emp-total-war'
  const state = scenario(cardId)
  const player = state.players[0]
  const entries = ['emp-guard', 'emp-medic', 'tower-research-note', 'emp-recruit']
    .map(cardId => ({ cardId, instanceId: state.nextInstanceId++ }))
  const copy = getGameText().cards[cardId]

  assert.ok(parseCatalogSource('card', cardsById.get(cardId), copy))
  assert.match(copy.text, /카드를 1장 뽑는다\..*비용 3 이하의 하수인/)
  player.deck = entries.toReversed()
  player.mana = 3

  const result = play(state)

  assert.equal(result.players[0].mana, 0)
  assert.deepEqual(result.players[0].hand, entries.slice(0, 3))
  assert.deepEqual(result.players[0].deck, entries.slice(3))
})

test('conditional draw keeps the stopping card, respects base cost and isolates on-draw reactions', () => {
  const extra = { id: 'draw-again', type: 'unit', cost: 3, attack: 1, health: 1, tags: [], effects: [{ ...draw, trigger: 'onDraw' }] }
  const deck = [extra.id, 'tower-research-note', 'emp-recruit', 'neutral-haika-shirburn', 'emp-recruit']
  const state = setup({ repeatWhile: chain, effects: [draw] }, deck, [extra])
  state.players[0].deck[1].costAdjustment = -5
  const [action] = legalBattleActions(state, 0).filter(action => action.type === 'cast')
  const result = play(state)

  assert.deepEqual(result.players[0].hand.map(entry => entry.cardId), deck.slice(0, 4))
  assert.equal(result.players[0].deck.length, 1)
  assert.deepEqual(previewBattleAction(state, 0, state.randomState, action).players[0].hand, result.players[0].hand)
  assert.equal(state.players[0].deck.length, deck.length)
})

function fillHand(state) {
  while (state.players[0].hand.length < BATTLE_RULES.HAND_LIMIT) {
    state.players[0].hand.push({ instanceId: state.nextInstanceId++, cardId: 'emp-recruit' })
  }
}

test('casting from a full hand opens one slot, then the next matching card burns and stops the chain', () => {
  const state = setup({ repeatWhile: chain, effects: [draw] }, ['emp-recruit', 'emp-recruit', 'emp-recruit'])
  fillHand(state)
  const [untouched, burned, drawn] = state.players[0].deck
  const full = play(state)

  assert.equal(full.players[0].hand.length, BATTLE_RULES.HAND_LIMIT)
  assert.deepEqual(full.players[0].hand.at(-1), drawn)
  assert.deepEqual(full.players[0].graveyard.at(-1), burned)
  assert.deepEqual(full.players[0].deck, [untouched])
  assert.deepEqual(full.history.slice(state.history.length).map(entry => entry.kind), ['play', 'draw', 'burn'])
})

test('a full hand at the start of the loop burns only one card and skips its draw trigger', () => {
  const extra = { id: 'burned-unit', type: 'unit', cost: 2, attack: 1, health: 1, tags: [], effects: [{ ...draw, trigger: 'onDraw' }] }
  const state = setup({ repeatWhile: chain, effects: [draw] }, ['emp-recruit', extra.id, 'emp-recruit'],
    [extra], [{ ...draw, trigger: 'onPlay' }])
  fillHand(state)
  const result = play(state)

  assert.equal(result.players[0].hand.length, BATTLE_RULES.HAND_LIMIT)
  assert.equal(result.players[0].graveyard.at(-1).cardId, extra.id)
  assert.equal(result.players[0].deck.length, 1)
  assert.deepEqual(result.history.slice(state.history.length).map(entry => entry.kind), ['play', 'draw', 'burn'])
})

test('a nonmatching card filling the final slot prevents any further draw attempt', () => {
  const state = setup({ repeatWhile: chain, effects: [draw] }, ['tower-research-note', 'emp-recruit'])
  fillHand(state)
  const result = play(state)

  assert.equal(result.players[0].hand.length, BATTLE_RULES.HAND_LIMIT)
  assert.equal(result.players[0].hand.at(-1).cardId, 'tower-research-note')
  assert.equal(result.players[0].deck.length, 1)
  assert.deepEqual(result.history.slice(state.history.length).map(entry => entry.kind), ['play', 'draw'])
})

test('a matching last card leads to one fatigue attempt even when it fills the hand', () => {
  const state = setup({ repeatWhile: chain, effects: [draw] }, ['emp-recruit'])
  fillHand(state)
  const result = play(state)

  assert.equal(result.players[0].health, state.players[0].health - BATTLE_RULES.FATIGUE_GROWTH)
  assert.equal(result.players[0].hand.length, BATTLE_RULES.HAND_LIMIT)
  assert.deepEqual(result.history.slice(state.history.length).map(entry => entry.kind), ['play', 'draw', 'fatigue'])
})

test('draw repeat stops at the first fatigue and never reuses a previous draw', () => {
  const empty = play(setup({ repeatWhile: chain, effects: [draw] }, ['emp-recruit']))
  assert.equal(empty.history.filter(entry => entry.kind === 'fatigue').length, 1)
})

test('fixed repeat resolves a new target choice each time after the previous death', () => {
  const state = setup({ amount: 2, effects: [{ ...damage, target: 'chosenEnemyUnit', amount: 2 }] })
  addUnit(state, 1, 'emp-recruit')
  addUnit(state, 1, 'emp-recruit')
  let next = play(state)

  for (const expected of [2, 1]) {
    const choices = legalBattleActions(next, 0)
    assert.equal(choices.length, expected)
    next = applyBattleAction(next, 0, choices[0])
  }
  assert.equal(next.pendingChoice, null)
  assert.equal(next.players[1].board.filter(Boolean).length, 0)
})

test('금단마도: 개문은 소환 배치를 기다리며 무작위 효과를 5회 독립적으로 발동한다', () => {
  const state = scenario('tower-forbidden-opening')
  // 이 시드는 광역 피해, 영웅 피해, 수문장 소환 두 번, 영웅 피해 순서로 추첨한다.
  state.randomState = 13
  const heroHealth = state.players[1].health
  const damaged = play(state)

  assert.equal(damaged.players[1].health, heroHealth - 3)
  assert.equal(damaged.pendingSummon.cardId, 'tower-abyss-gatekeeper')
  const first = place(damaged, 0)
  assert.equal(first.pendingSummon.cardId, 'tower-abyss-gatekeeper')
  const finished = place(first, 1)

  assert.equal(finished.pendingSummon, null)
  assert.equal(finished.players[1].health, heroHealth - 6)
  assert.deepEqual(finished.players[0].board.slice(0, 2).map(unit => unit.cardId),
    ['tower-abyss-gatekeeper', 'tower-abyss-gatekeeper'])

  for (let i = 0; i < state.players[0].board.length; i++) addUnit(state, 0, 'emp-recruit')
  const fullBoard = play(state)

  assert.equal(fullBoard.pendingSummon, null)
  assert.equal(fullBoard.players[1].health, heroHealth - 6)
  assert.equal(fullBoard.randomState, finished.randomState)
})

test('condition is checked after the first execution and after each placement', () => {
  const repeatWhile = { type: 'conditions', conditions: [{ type: 'unitCount', side: 'friendly', min: 2, not: true }] }
  const state = setup({ repeatWhile, effects: [{ type: 'summon', cardId: 'emp-recruit', amount: 1 }] })
  const one = place(play(state), 0)
  const two = place(one, 2)
  assert.equal(two.pendingSummon, null)
  assert.equal(two.players[0].board.filter(Boolean).length, 2)

  const once = play(setup({ repeatWhile: { type: 'conditions', conditions: [{ type: 'unitCount', min: 1 }] }, effects: [damage] }))
  assert.equal(once.players[1].health, state.players[1].health - 1)
})

test('repeat limits bound a condition that remains true and validate workshop inputs', () => {
  const repeatWhile = { type: 'conditions', conditions: [{ type: 'unitCount', min: 0 }] }
  const rule = { repeatWhile, effects: [damage] }
  const state = setup(rule)
  state.players[1].health = state.players[1].maxHealth = 100
  assert.equal(play(state).players[1].health, 100 - BATTLE_RULES.REPEAT_LIMIT)
  for (const invalid of [{ amount: 0 }, { amount: 1.5 }, { amount: BATTLE_RULES.REPEAT_LIMIT + 1 },
    { repeatWhile: { type: 'conditions', conditions: [] } }, { repeatWhile: { type: 'drawnCard', filter: { maxCost: -1 } } }]) {
    assert.throws(() => parseWorkshopCard(draft({ ...rule, ...invalid })))
  }
  const preview = draftPreview(draft({ repeatWhile: chain, effects: [draw] }), getGameText())
  assert.ok(preview.valid)
  assert.match(preview.copy.text, /1장.*비용 3 이하의 하수인/)
})

test('nested repeats use independent draw results and a shared execution limit', () => {
  const inner = { type: 'repeat', amount: 2, effects: [draw] }
  const deck = ['emp-recruit', 'emp-recruit', 'emp-recruit']
  const isolated = play(setup({ repeatWhile: chain, effects: [inner] }, deck))

  assert.equal(isolated.players[0].hand.length, 2)
  const repeat = { type: 'repeat', amount: BATTLE_RULES.REPEAT_LIMIT, effects: [damage] }
  const state = setup({ amount: BATTLE_RULES.REPEAT_LIMIT, effects: [repeat] })
  state.players[1].health = state.players[1].maxHealth = 100

  assert.equal(play(state).players[1].health, 100 - (BATTLE_RULES.REPEAT_LIMIT - 1))
})
