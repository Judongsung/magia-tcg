import assert from 'node:assert/strict'
import { TRAINING_SPLIT } from '../../../../../src/constants/ai/learning.ts'
import type { DeckDefinition } from '../../../../../src/game/decks/definition.ts'
import { COVERAGE_TIER } from '../../../diversity/coverage.ts'
import { composition } from '../../../diversity/pool.ts'
import { hash } from '../../planGeneration.ts'
import type { Source } from '../selection.ts'

type Schedule = {
  roster: DeckDefinition[]
  fixtures: Source['fixture'][]
  catalog: string
  policy: string
  temperature: number
  counts: Record<string, Record<string, number>>
}
export type Extension = { parent: string; start: number }

export function checkExtension(previous: Buffer, plan: Schedule & { extension: Extension }) {
  const base: Schedule = JSON.parse(previous.toString())
  const { parent, start } = plan.extension
  assert.equal(parent, hash(previous), 'Unexpected parent schedule')
  assert.equal(start, base.fixtures.length)
  assert.equal(base.catalog, plan.catalog)
  assert.equal(base.policy, plan.policy)
  assert.equal(base.temperature, plan.temperature)
  assert.deepEqual(plan.fixtures.slice(0, start), base.fixtures)
  assert.deepEqual(plan.roster.slice(0, base.roster.length), base.roster)
  assert.equal(new Set(plan.fixtures.map(f => f.seed)).size, plan.fixtures.length)
  assert.equal(new Set(plan.roster.map(d => d.id)).size, plan.roster.length)
  const prior = new Set(base.roster.map(composition))
  for (const fixture of plan.fixtures.slice(start)) {
    assert.equal(fixture.split, TRAINING_SPLIT.TRAIN)
    if (fixture.tier === COVERAGE_TIER.ORIGINAL || fixture.tier === COVERAGE_TIER.HERO) continue
    for (const index of [fixture.a, fixture.b]) {
      const key = composition(plan.roster[index])
      assert.ok(!prior.has(key), 'Repeated variant composition')
      prior.add(key)
    }
  }
}

// Keep the previous schedule verbatim as a prefix. Only the suffix is played
// and written to this run's batch files. IDs enter state hashes before play.
export function extendSchedule<T extends Schedule>(previous: Buffer, fresh: T, variants: Set<string>) {
  const base: Schedule = JSON.parse(previous.toString())
  const start = base.fixtures.length
  const roster = base.roster.slice()
  const positions = new Map(roster.map((d, i) => [d.id, i]))
  const map = fresh.roster.map(deck => {
    if (variants.has(deck.id)) return roster.push({ ...deck, id: deck.id + '-' + start }) - 1
    const existing = positions.get(deck.id)
    if (existing === undefined) return roster.push(deck) - 1
    assert.deepEqual(deck, roster[existing])

    return existing
  })
  const fixtures = base.fixtures.concat(fresh.fixtures.map(f => ({ ...f, a: map[f.a], b: map[f.b] })))
  const counts = structuredClone(base.counts)
  for (const [tier, games] of Object.entries(fresh.counts[TRAINING_SPLIT.TRAIN])) {
    const train = counts[TRAINING_SPLIT.TRAIN]
    train[tier] = (train[tier] ?? 0) + games
  }
  const plan = { ...fresh, roster, fixtures, counts, extension: { parent: hash(previous), start } }
  checkExtension(previous, plan)

  return plan
}
