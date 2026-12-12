import assert from 'node:assert/strict'
import test from 'node:test'
import { decks } from '../../src/catalog/decks/index.ts'
import { AI_SETTINGS, SYNERGY_SUPPORT } from '../../src/constants/battle/ai.ts'
import { createPositionScorer } from '../../src/game/ai/evaluate.ts'
import { chooseDefaultAction } from '../../src/game/ai/gameplay.ts'
import { chooseStandardAction } from '../../src/game/ai/strategies/standard.ts'
import { strategyFor } from '../../src/game/ai/strategy.ts'
import { synergyBonus } from '../../src/game/ai/synergy.ts'
import { applyBattleAction } from '../../src/game/battle/index.ts'
import { scenario } from '../helpers/scenario.mjs'
import { play } from '../helpers/actions.mjs'

const ETERNAL_FLAME_POWER = 'krapadila-eternal-flame-power'
const EMBER = 'krapadila-undying-ember'
const BRAZIER = 'krapadila-open-brazier'
const GENERATOR = 'krapadila-kindling'
const OFF = { ...AI_SETTINGS, SYNERGY: 0 }

function opening(hand = [], deck = []) {
  const state = scenario(ETERNAL_FLAME_POWER)
  const player = state.players[0]
  const entry = cardId => ({ cardId, instanceId: state.nextInstanceId++ })

  player.deckId = 'npc-krapadila'
  player.strategyId = 'deck-krapadila'
  player.mana = player.maxMana = 3
  player.powerUsed = true
  player.hand.push(...hand.map(entry))
  player.deck = deck.map(entry)

  return state
}

test('세 불씨 덱은 영원한 불의 권능 2장을 사용하며 일반 상대는 기본 덱과 같은 전략을 쓴다', () => {
  for (const id of ['deck-krapadila', 'npc-krapadila', 'hellfire-abraham']) {
    const deck = decks.find(d => d.id === id)
    assert.equal(deck.cards.reduce((n, c) => n + c.count, 0), 30)
    assert.equal(deck.cards.find(c => c.cardId === ETERNAL_FLAME_POWER).count, 2)
    assert.ok(!deck.cards.some(c => ['neutral-rupture', 'neutral-suppression-wave'].includes(c.cardId)))
    assert.ok(strategyFor(deck.strategyId ?? id).synergy > 0)
    if (id === 'npc-krapadila') assert.equal(deck.strategyId, 'deck-krapadila')
  }
})

test('불씨 분기와 화로 배율을 직접 세고 한 단계 생성 카드는 낮게 평가한다', () => {
  const root = opening([EMBER, BRAZIER, GENERATOR], [EMBER, GENERATOR, 'krapadila-dragon-god'])
  const next = play(root)
  const { HAND, DECK } = SYNERGY_SUPPORT
  const expected = Math.sqrt(2 * HAND.DIRECT + HAND.GENERATOR + DECK.DIRECT + DECK.GENERATOR)
  const bonus = synergyBonus(root, 0)

  assert.equal(bonus(next), expected)
  assert.equal(synergyBonus(next, 0)(next), 0)
  next.players[0].hand = []
  assert.equal(bonus(next), expected)
  assert.equal(synergyBonus(root, 1)(next), 0)
  next.result = { winner: 1, reason: 'hero-defeated' }
  assert.equal(bonus(next), 0)
})

test('시너지는 상대 비공개 정보와 무덤을 읽지 않고 조건이 다른 보정에는 가점을 주지 않는다', () => {
  const root = opening(['neutral-rupture'], ['krapadila-dragon-god'])
  const next = play(root)
  for (const pile of [root.players[1].hand, root.players[1].deck, root.players[0].graveyard]) {
    pile.push({ cardId: EMBER, instanceId: root.nextInstanceId++ })
  }
  assert.equal(synergyBonus(root, 0)(next), 0)

  const source = opening([EMBER])
  const outcome = play(source)
  for (const patch of [{ tag: 'machine' }, { side: 'enemy' }, { amount: -1 }]) {
    const altered = structuredClone(outcome)
    Object.assign(altered.valueModifiers[0].modifier, patch)
    assert.equal(synergyBonus(source, 0)(altered), 0)
  }
})

test('같은 보정도 연관 카드가 많을수록 가점 증가폭은 작아지고 프리셋을 끄면 사라진다', () => {
  const root = opening([EMBER, EMBER])
  const next = play(root)
  const profile = strategyFor('deck-krapadila')
  const score = synergy => createPositionScorer(root, 0, { ...profile, synergy }, AI_SETTINGS)(next)

  assert.ok(Math.abs(score(1) - score(0) - AI_SETTINGS.SYNERGY * Math.sqrt(2 * SYNERGY_SUPPORT.HAND.DIRECT)) < 1e-9)
  assert.equal(score(0), score(undefined))
  assert.equal(score(0), createPositionScorer(root, 0, profile, OFF)(next))
})

test('즉시 피해가 없어도 두 전략 모두 연관 카드가 있을 때 영원한 불의 권능에 투자한다', () => {
  const state = opening([EMBER, EMBER], [GENERATOR, BRAZIER])
  const unsupported = opening([], ['emp-recruit'])
  const initial = structuredClone(state)

  for (const decide of [chooseStandardAction, chooseDefaultAction]) {
    assert.equal(decide(state, 0, OFF).type, 'end-turn')
    assert.equal(decide(unsupported, 0).type, 'end-turn')
    assert.deepEqual(decide(state, 0), { type: 'cast', instanceId: state.players[0].hand[0].instanceId })
  }
  assert.deepEqual(state, initial)
})

test('시너지보다 이번 턴 영웅 처치가 우선이다', () => {
  const state = opening([EMBER, GENERATOR, BRAZIER])
  const lethal = state.players[0].hand.find(card => card.cardId === GENERATOR)
  state.players[1].health = 2

  for (const decide of [chooseStandardAction, chooseDefaultAction]) {
    const action = decide(state, 0)
    assert.equal(action.instanceId, lethal.instanceId)
    assert.equal(applyBattleAction(state, 0, action).result.winner, 0)
  }
})

test('카드 이름에 의존하지 않고 중독 부여와 하수인 태그도 판정한다', () => {
  const state = opening(['suwume-poison-vessel', 'principia-guardian-heracles'])
  const bonus = synergyBonus(state, 0)
  for (const modifier of [
    { value: 'statusStacks', side: 'both', status: 'poison', amount: 1 },
    { value: 'unitAttack', side: 'friendly', tag: 'unidentified', amount: 1 },
  ]) {
    assert.equal(bonus({ ...state, valueModifiers: [{ owner: 0, modifier }] }), Math.sqrt(SYNERGY_SUPPORT.HAND.DIRECT))
  }
})
