import assert from 'node:assert/strict'
import test from 'node:test'
import { decks } from '../../src/catalog/decks/index.ts'
import { officialCardsById } from '../../src/catalog/cards/index.ts'
import { DECK_DIFFICULTY } from '../../src/constants/decks.ts'
import { AI_SETTINGS } from '../../src/constants/battle/ai.ts'
import { decisionBudget } from '../../src/game/ai/gameplay.ts'
import { isCompleteDeck } from '../../src/game/decks/rules.ts'
import { splitForSeed } from '../../scripts/ai-training/extract.ts'
import { exposureObserver } from '../../scripts/ai-training/diversity/exposure.ts'
import { ARM, BENCHMARK, RESERVED, GROUP, composition, pairedPool, trainingPool } from '../../scripts/ai-training/diversity/pool.ts'
import { pairedSchedule } from '../../scripts/ai-training/diversity/paired.ts'
import { simulateMatch } from '../../scripts/ai-simulation/matches/match.ts'
import { BUDGET, trainingSchedule } from '../../scripts/ai-training/diversity/schedule.ts'
import { play } from '../helpers/actions.mjs'
import { addUnit, scenario } from '../helpers/scenario.mjs'

test('훈련 덱은 원본의 난이도와 전략을 보존하고 양쪽 빔에 지옥불 예산을 준다', () => {
  const originals = structuredClone(decks)
  const pool = trainingPool(ARM.MIXED)

  assert.ok(originals.some(deck => deck.aiOpponent && deck.difficulty !== DECK_DIFFICULTY.HELLFIRE))
  assert.deepEqual(decks, originals)
  for (const { deck, parent } of pool) {
    assert.equal(deck.difficulty, DECK_DIFFICULTY.HELLFIRE)
    assert.equal(decisionBudget(deck.difficulty).limit, AI_SETTINGS.MAX_PREVIEWS)
    const source = originals.find(item => item.id === (parent ?? deck.id))
    assert.equal(deck.strategyId ?? deck.id, source.strategyId ?? source.id)
    assert.equal(deck.hellfireOpponent, source.hellfireOpponent)
  }
})

test('짝지은 학습 대진은 원본 조합마다 양쪽을 번갈아 교체하고 검증과 시험은 공유한다', () => {
  const pool = pairedPool()
  const byId = new Map(pool.map(m => [m.deck.id, m]))
  const parents = pool.filter(m => !m.parent)
  const excluded = new Set([pairedSchedule(pool, new Set())[0].seed])
  const schedule = pairedSchedule(pool, excluded)
  const changes = new Set()
  const used = new Set()

  assert.deepEqual(schedule, pairedSchedule(pool, excluded))
  assert.equal(new Set(pool.map(m => composition(m.deck))).size, parents.length * 3)
  for (const { deck, parent } of pool) {
    if (!parent) continue
    const base = byId.get(parent).deck
    assert.equal(deck.heroId, base.heroId)
    assert.equal(deck.strategyId, base.strategyId ?? parent)
    assert.ok(isCompleteDeck(deck.cards, deck.faction, officialCardsById))
    const retained = base.cards.reduce((n, c) =>
      n + Math.min(c.count, deck.cards.find(other => c.cardId === other.cardId)?.count ?? 0), 0)
    assert.equal(retained, 24)
  }
  for (const { seed, base, varied, side, split } of schedule) {
    assert.ok(!excluded.has(seed))
    excluded.add(seed)
    assert.equal(splitForSeed(seed), split)
    assert.notEqual(base[0], base[1])
    if (split !== 'train') {
      assert.deepEqual(varied, base)
      continue
    }
    assert.equal(base[1 - side], varied[1 - side])
    assert.equal(byId.get(varied[side]).parent, base[side])
    changes.add([base[side], base[1 - side]].join('/'))
    used.add(varied[side])
  }
  assert.equal(changes.size, parents.length * (parents.length - 1))
  assert.equal(used.size, parents.length * 2)
})

test('기본 빔 교사도 양측의 실제 프리뷰 사용량을 기록한다', () => {
  const pair = trainingPool(ARM.BASE).slice(0, 2).map(member => member.deck)
  const setup = { matchId: 1, seed: 73, deckIds: pair.map(d => d.id), startingPlayer: 0 }
  const samples = []
  const { match, actions } = simulateMatch(pair, setup, undefined, (_, previews) => samples.push(previews))

  assert.ok(match.result)
  assert.equal(samples.length, actions.length)
  assert.ok(samples.every(n => n <= AI_SETTINGS.MAX_PREVIEWS))
  for (const side of [0, 1]) assert.ok(actions.some((a, i) => a.owner === side && samples[i] > 0))
})

test('손패 중복과 배치 칸을 합치고 조건부 효과의 사용 기회와 실제 사용을 구분한다', () => {
  const state = scenario('emp-guard-rotation')
  const hand = state.players[0].hand
  hand.push({ ...hand[0], instanceId: state.nextInstanceId++ }, { cardId: 'emp-recruit', instanceId: state.nextInstanceId++ })
  const cards = new Map()
  const observe = exposureObserver(cards)
  const entry = { owner: 0, action: { type: 'cast', instanceId: hand[0].instanceId } }

  observe(state, entry, play(state))
  assert.equal(cards.get('emp-recruit').opportunities, 1)
  const counts = cards.get(hand[0].cardId)
  assert.equal(counts.opportunities, 1)
  assert.equal(counts.conditionMet, 0)
  assert.equal(counts.uses, 1)

  const ally = addUnit(state, 0, 'emp-recruit')
  ally.equipment = [{ cardId: 'emp-blade', instanceId: state.nextInstanceId++ }]
  observe(state, entry, play(state))
  assert.equal(counts.seen, 1)
  assert.equal(counts.playable, 1)
  assert.equal(counts.played, 1)
  assert.equal(counts.conditionalOpportunities, 2)
  assert.equal(counts.conditionMet, 1)
  assert.equal(counts.conditionalUses, 1)
})

test('생성 덱은 세력과 덱 편성 제한을 지키며 평가 전용 카드와 원본 덱을 복제하지 않는다', () => {
  const reference = trainingPool(ARM.EXPANDED)
  const known = new Set(reference.flatMap(({ deck }) => deck.cards.map(row => row.cardId)))
  const reserved = decks.filter(deck => [...BENCHMARK, ...RESERVED].includes(deck.id))
  const unseen = new Set(reserved.flatMap(deck => deck.cards.map(row => row.cardId)).filter(id => !known.has(id)))
  const pool = trainingPool(ARM.MIXED)

  assert.deepEqual(pool, trainingPool(ARM.MIXED))
  assert.equal(new Set(pool.map(item => composition(item.deck))).size, pool.length)
  assert.ok(unseen.size)
  for (const { deck, group, parent } of pool) {
    assert.ok(isCompleteDeck(deck.cards, deck.faction, officialCardsById))
    assert.ok(!deck.cards.some(row => unseen.has(row.cardId)))
    if (group === GROUP.OFFICIAL) continue
    const original = decks.find(entry => entry.id === parent)
    assert.equal(original.heroId, deck.heroId)
    assert.notEqual(composition(original), composition(deck))
    if (group === GROUP.VARIANT) {
      const retained = original.cards.reduce((total, row) =>
        total + Math.min(row.count, deck.cards.find(other => row.cardId === other.cardId)?.count ?? 0), 0)
      assert.equal(retained, 24)
    }
  }
})

test('훈련 덱이 달라도 같은 시드와 검증·시험 대진을 쓰고 모든 덱을 선후공에 배치한다', () => {
  const base = trainingPool(ARM.BASE)
  for (const count of Object.values(BUDGET)) {
    const reference = trainingSchedule(ARM.BASE, base, base, count)
    for (const arm of Object.values(ARM)) {
      const pool = trainingPool(arm)
      const rows = trainingSchedule(arm, pool, base, count)
      const training = rows.filter(row => row.split === 'train')
      assert.deepEqual(rows.map(row => row.seed), reference.map(row => row.seed))
      assert.equal(new Set(rows.map(row => row.seed)).size, rows.length)
      assert.ok(rows.every(row => row.deckIds[0] !== row.deckIds[1] && splitForSeed(row.seed) === row.split))
      assert.equal(training.length * 2, count)
      assert.equal(new Set(training.flatMap(row => row.deckIds)).size, pool.length)
      assert.deepEqual(rows.slice(training.length), reference.slice(training.length))
    }
  }
})
