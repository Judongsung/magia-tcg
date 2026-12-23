import assert from 'node:assert/strict'
import test from 'node:test'
import { officialHeroesById } from '../../src/catalog/heroes/index.ts'
import { coverageParents, coveragePlan } from '../../scripts/ai-training/diversity/coverage.ts'
import { auditPlans } from '../../scripts/ai-training/diversity/auditCoverage.ts'
import { composition } from '../../scripts/ai-training/diversity/pool.ts'

const parents = coverageParents()
const count = Math.ceil(parents.length / 2) * 2
const budget = { original: count, hero: count, small: count, medium: count, large: count }
const held = { validation: 12, test: 12 }
const exclusions = { seeds: [], compositions: [] }
const plans = coveragePlan([], budget, held)

test('추가 학습은 모든 원본 덱을 사용하고 교체 구간과 평가 전용 구성을 분리한다', () => {
  assert.deepEqual(coveragePlan([], budget, held), plans)
  const stats = auditPlans(plans, exclusions)
  assert.deepEqual(stats.train, budget)
  assert.deepEqual(stats.validation, { small: 4, medium: 4, large: 4 })
  const parent = new Map(parents.map(d => [d.id, d]))
  const { pool, schedule } = plans.train
  const byId = new Map(pool.map(m => [m.deck.id, m]))
  const played = new Set(schedule.flatMap(g => g.deckIds))
  assert.equal(played.size, pool.length)
  for (const id of ['npc-haran-duel', 'npc-principia-engineers']) {
    assert.ok(played.has(id))
    assert.ok(pool.some(m => m.parent === id && composition(m.deck) !== composition(parent.get(id))))
  }
  for (const { tier, deckIds } of schedule) {
    for (const id of deckIds) {
      const { deck, parent: key } = byId.get(id)
      const base = parent.get(key ?? id)
      assert.equal(deck.difficulty, 'hellfire')
      if (base.hellfireOpponent && officialHeroesById.get(base.heroId).opponentOnly) assert.equal(deck.heroId, base.heroId)
      if (tier === 'hero') {
        assert.notEqual(deck.heroId, base.heroId)
        assert.equal(composition(deck), composition(base))
      }
    }
  }
})

test('학습에 빠진 덱, 중복 시드, 잘못된 교체 구간과 평가 구성 재사용을 거부한다', () => {
  const unplayed = structuredClone(plans)
  const unused = unplayed.train.pool.find(m => m.parent && !parents.some(p => composition(p) === composition(m.deck)))
  unplayed.train.schedule = unplayed.train.schedule.filter(g => !g.deckIds.includes(unused.deck.id))
  assert.throws(() => auditPlans(unplayed, exclusions), /Unused train decks/)
  const seed = plans.train.schedule[0].seed
  assert.throws(() => auditPlans(plans, { ...exclusions, seeds: [seed] }), /Repeated seed/)
  const signature = composition(plans.test.pool[0].deck)
  assert.throws(() => auditPlans(plans, { ...exclusions, compositions: [signature] }), /Repeated card composition/)
  const altered = structuredClone(plans)
  altered.train.schedule.find(g => g.tier === 'original').tier = 'medium'
  assert.throws(() => auditPlans(altered, exclusions))
  const next = coveragePlan([seed], budget, held, [signature])
  assert.ok(next.train.schedule.every(g => g.seed !== seed))
  auditPlans(next, { seeds: [seed], compositions: [signature] })
})
