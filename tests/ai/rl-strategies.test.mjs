import test from 'node:test'
import assert from 'node:assert/strict'
import { officialHeroesById } from '../../src/catalog/heroes/index.ts'
import { officialCardsById } from '../../src/catalog/cards/index.ts'
import { isCompleteDeck } from '../../src/game/decks/rules.ts'
import { composition, reservedCompositions, replacementPool } from '../../scripts/ai-training/diversity/pool.ts'
import { assertSameSettings, gamePosition, sampleSeed, settings, trainingSchedule, assertSchedule } from '../../scripts/ai-training/reinforcement/strategies/schedule.ts'
import { deckKey } from '../../scripts/ai-training/reinforcement/strategies/decks.ts'
import { policySchedule } from '../../scripts/ai-training/reinforcement/policySchedule.ts'
import { planGeneration } from '../../scripts/ai-training/reinforcement/planGeneration.ts'
import { coverageBudget, coverageParents } from '../../scripts/ai-training/diversity/coverage.ts'

test('coverage keeps all eligible families, swaps heroes and reserves evaluation seeds and compositions', () => {
  const reservations = { seeds: [], compositions: [], runSeed: 41 }
  const make = blocked => settings('ppo', 'coverage', 64, .5, blocked)
  const config = make(reservations)
  const schedule = trainingSchedule(config, 1)
  const { fixtures, roster } = schedule
  const parents = new Map(coverageParents().map(d => [d.id, d]))
  for (const id of ['npc-haran-duel', 'npc-principia-engineers']) assert.ok(parents.has(id))
  for (const p of parents.values()) {
    assert.ok(roster.some(d => d.id === p.id || d.strategyId === (p.strategyId ?? p.id)))
  }
  const counts = Object.groupBy(fixtures, f => f.tier)
  for (const [tier, games] of Object.entries(coverageBudget(64))) assert.equal(counts[tier].length * 2, games)
  assert.equal(fixtures.length, 64)
  assert.ok(fixtures.every(f => f.a !== f.b && f.split === 'train'))
  const first = counts.small[0]
  const reserved = composition(roster[first.a])
  const blocked = trainingSchedule(make({ seeds: [first.seed], compositions: [reserved] }), 1)
  assert.ok(blocked.fixtures.every(f => f.seed !== first.seed))
  assert.ok(blocked.roster.every(d => composition(d) !== reserved))
  assert.deepEqual(trainingSchedule(config, 1), schedule)
  assert.notDeepEqual(trainingSchedule(config, 2).fixtures, fixtures)
  assert.throws(() => assertSameSettings(config, make({ ...reservations, runSeed: 42 })))
  assert.throws(() => settings('ppo', 'coverage', 64))
})

test('group training changes the action stream only, preserving the paired deal and PPO order', () => {
  const ppo = trainingSchedule(settings('ppo', 'original', 64), 1)
  const group = settings('group-relative', 'original', 64)
  const current = trainingSchedule(group, 1)
  assert.deepEqual(current, ppo)
  assert.deepEqual(ppo.fixtures, policySchedule(ppo.roster.length, [], 1, true))
  for (const [i, { seed }] of current.fixtures.entries()) {
    const streams = new Set()
    for (let j = 0; j < group.groupSize * 2; j++) {
      const { fixture, replica, startingPlayer } = gamePosition(i * 8 + j, group.groupSize)
      assert.equal(fixture, i)
      assert.equal(startingPlayer, j % 2)
      streams.add(sampleSeed(seed, replica))
    }
    assert.equal(streams.size, 4)
    assert.ok(streams.has(seed))
  }
})

test('varied pairs preserve deck rules, parent matchups and same-tier starts across generations', () => {
  const config = settings('group-relative', 'varied', 64)
  const original = trainingSchedule(settings('group-relative', 'original', 64), 1)
  const first = trainingSchedule(config, 1)
  const next = trainingSchedule(config, 2)
  assertSchedule(JSON.parse(JSON.stringify({ ...config, generation: 1, ...first })))
  assert.notDeepEqual(first.fixtures, next.fixtures)
  const allowed = new Set(replacementPool(original.roster).map(c => c.id))
  const reserved = reservedCompositions()
  const range = n => n === 0 ? 0 : n <= 4 ? 1 : n <= 7 ? 2 : 3
  const seen = new Set()
  let changedHero = false
  for (const { roster, fixtures } of [first, next]) {
    assert.equal(new Set(roster.map(deckKey)).size, roster.length)
    for (const { parents, a, b } of fixtures) {
      const sizes = [a, b].map((i, seat) => {
        const parent = roster[parents[seat]]
        const deck = roster[i]
        assert.ok(isCompleteDeck(deck.cards, parent.faction, officialCardsById))
        assert.ok(!reserved.has(composition(deck)))
        assert.ok(deck.cards.every(c => allowed.has(c.cardId)))
        const hero = officialHeroesById.get(deck.heroId)
        assert.equal(hero.faction, deck.faction)
        if (parent.hellfireOpponent && officialHeroesById.get(parent.heroId).opponentOnly) {
          assert.equal(deck.heroId, parent.heroId)
        } else assert.ok(!hero.opponentOnly)
        const counts = new Map(parent.cards.map(c => [c.cardId, c.count]))
        const swaps = deck.cards.reduce((n, c) => n + Math.max(0, c.count - (counts.get(c.cardId) ?? 0)), 0)
        if (!swaps && deck.heroId !== parent.heroId) changedHero = true
        seen.add(swaps)
        return swaps
      })
      assert.equal(range(sizes[0]), range(sizes[1]))
    }
  }
  assert.ok(changedHero)
  assert.deepEqual([...seen].sort((a, b) => a - b), Array.from({ length: 11 }, (_, i) => i))
})

test('invalid requests and tampered group schedules fail before training', () => {
  for (const args of [['bad'], ['ppo', 'bad'], ['ppo', 'original', 0], ['ppo', 'original', 1, 0]]) {
    assert.throws(() => settings(...args))
  }
  const config = settings('group-relative')
  for (const change of [{ temperature: 1 }, { decks: 'varied' }, { excluded: [1] }, { strategy: 'ppo' }, { pairs: 32 }]) {
    assert.throws(() => assertSameSettings({ ...config, ...change }, config))
  }
  assert.throws(() => trainingSchedule({ ...config, pairs: 65 }, 1))
  const schedule = trainingSchedule(config, 1)
  for (const change of [{ pairs: -1 }, { pairs: 0 }, { excluded: [1.5] }, { temperature: 0 }, { groupSize: undefined }]) {
    assert.throws(() => assertSchedule({ ...config, generation: 1, ...schedule, ...change }))
  }
  schedule.fixtures[0].seed++
  assert.throws(() => assertSchedule({ ...config, generation: 1, ...schedule }))
})

test('a short schedule walks the same ring with a balanced mix of opponents and seats', () => {
  const compact = [1, 2, 3, 4].map(i => policySchedule(22, [], i, true, 16))
  const unordered = f => [f.a, f.b].sort((a, b) => a - b)
  assert.deepEqual(compact.flat().map(unordered), policySchedule(22, [], 1, true).map(unordered))
  for (const [i, fixtures] of compact.entries()) {
    assert.equal(fixtures.filter(f => f.owner === 1).length, 8)
    const opponents = Object.groupBy(fixtures, f => f.opponent)
    assert.equal(Object.keys(opponents).length, i ? 4 : 3)
    for (const rows of Object.values(opponents)) {
      assert.ok(Math.abs(rows.filter(f => f.owner === 0).length * 2 - rows.length) <= 1)
    }
  }
})

test('compact runs reject a legacy refit and empty exclusion path before collection', async () => {
  const options = { model: import.meta.filename, strategy: 'ppo', train: 'critic', directml: 'python' }
  await assert.rejects(planGeneration('unused', 1, undefined, { ...options, refit: true }), /legacy/)
  await assert.rejects(planGeneration('unused', 1, undefined, { ...options, exclude: '' }), /--exclude/)
})
