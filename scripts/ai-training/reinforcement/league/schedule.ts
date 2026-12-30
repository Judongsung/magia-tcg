import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { TRAINING_SPLIT } from '../../../../src/constants/ai/learning.ts'
import { isValidSeed, shuffle } from '../../../../src/game/battle/random.ts'
import type { DeckDefinition } from '../../../../src/game/decks/definition.ts'
import { auditPlans } from '../../diversity/auditCoverage.ts'
import { coveragePlan, COVERAGE_TIER as T } from '../../diversity/coverage.ts'
import { composition } from '../../diversity/pool.ts'
import { deriveSeed } from '../../policy/seeds.ts'
import { hash } from '../planGeneration.ts'
import archetypes from '../preference/balance/archetypes.json' with { type: 'json' }
import { START } from '../preference/balance/strata.ts'
import { STAGE } from '../preference/dataset/classify.ts'
import { sources } from '../preference/selection.ts'
import { seatPlan, type Config } from './pool.ts'

const FAMILIES = new Map(Object.entries(archetypes).flatMap(([family, ids]) => ids.map(id => [id, family] as const)))
export const CELLS = Object.keys(archetypes).flatMap(family => Object.values(STAGE).flatMap(phase =>
  Object.values(START).map(start => [family, phase, start].join('/'))))
const SEAT_STREAM = 1
const HASH = /^[0-9a-f]{64}$/
const CASE = /^\d+\/\d+\/\d+$/
const VERSION = 1

export function family(deck: DeckDefinition) {
  const name = FAMILIES.get(deck.strategyId ?? deck.id)
  assert.ok(name, 'Unknown deck family: ' + deck.id)

  return name
}

function items(input: unknown, pattern: RegExp) {
  assert.ok(Array.isArray(input) && input.every(x => typeof x === 'string' && pattern.test(x)), 'Invalid exclusion list')

  return new Set<string>(input)
}

export function reservations(path?: string) {
  assert.notEqual(path, '', 'Missing exclusion path')
  const bytes = path && readFileSync(path)
  const source = bytes ? JSON.parse(bytes.toString()) : { seedHashes: [], compositionHashes: [], caseIds: [] }
  const seeds = items(source.seedHashes, HASH)
  const decks = items(source.compositionHashes, HASH)
  const cases = items(source.caseIds, CASE)
  if (path) assert.ok(seeds.size && decks.size, 'Expected the cumulative Cloud B exclusions')
  if (source.smoke !== undefined) assert.equal(typeof source.smoke, 'boolean')
  if (source.priorCellCounts !== undefined) {
    const prior = source.priorCellCounts
    assert.ok(prior && typeof prior === 'object' && !Array.isArray(prior) &&
      Object.keys(prior).every(cell => CELLS.includes(cell)), 'Unknown or invalid balance cells')
  }
  const counts: Record<string, number> = {}
  for (const cell of CELLS) {
    const count = source.priorCellCounts?.[cell] ?? 0
    assert.ok(Number.isSafeInteger(count) && count >= 0)
    counts[cell] = count
  }

  return { seeds, decks, cases, counts, smoke: !path || source.smoke === true, digest: bytes ? hash(bytes) : null }
}
type Exclusions = ReturnType<typeof reservations>

export function reserveNext(prev: Exclusions, plan: Plan, offers: Offer[], smoke: boolean) {
  const counts = { ...prev.counts }
  const cases = offers.map(({ seed, matchId, step, cell }) => {
    counts[cell]++
    return [seed, matchId, step].join('/')
  })

  return { version: VERSION, smoke, seedHashes: [...prev.seeds, ...plan.fixtures.map(f => hash(String(f.seed)))],
    compositionHashes: [...prev.decks, ...plan.roster.map(d => hash(composition(d)))],
    caseIds: [...prev.cases, ...cases], priorCellCounts: counts }
}

function groupsOf<T>(values: T[], key: (value: T) => string) {
  const groups = new Map<string, T[]>()
  for (const value of values) {
    const id = key(value)
    const group = groups.get(id) ?? []
    group.push(value)
    groups.set(id, group)
  }

  return groups
}

// Rotate parents within each family, reshuffling the family order for each pass.
export function balancedOpponents() {
  const visits = new Map<string, number>()
  let groups: Map<string, DeckDefinition[]> | undefined
  const ring: string[] = []

  return (rng: { randomState: number }, parents: DeckDefinition[], count: number) => {
    if (!count) return []
    if (!groups) {
      // Adventure deck files can be enumerated in a different order across filesystems.
      groups = groupsOf(parents.toSorted((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0), family)
      assert.equal(groups.size, Object.keys(archetypes).length)
      for (const decks of groups.values()) shuffle(rng, decks)
    }
    const result: DeckDefinition[] = []
    for (let i = 0; i < count; i++) {
      if (!ring.length) {
        ring.push(...groups.keys())
        shuffle(rng, ring)
      }
      const key = ring.pop()!
      const decks = groups.get(key)!
      const n = visits.get(key) ?? 0
      result.push(decks[n % decks.length])
      visits.set(key, n + 1)
    }

    return result
  }
}

export function schedule(config: Config, games: number, seed: number, excluded: Exclusions) {
  assert.ok(isValidSeed(seed) && seed > 0 && Number.isSafeInteger(games) && games >= 2 && games % 2 === 0)
  const pairs = games / 2
  const third = Math.floor(pairs / 3)
  const small = third + Number(pairs % 3 > 0)
  const medium = third + Number(pairs % 3 > 1)
  const budget = { [T.ORIGINAL]: 0, [T.HERO]: 0, [T.SMALL]: small * 2, [T.MEDIUM]: medium * 2, [T.LARGE]: third * 2 }
  const plans = coveragePlan([], budget, { validation: 0, test: 0 }, [], seed, {
    opponents: balancedOpponents(),
    rejectSeed: value => excluded.seeds.has(hash(String(value))),
    rejectComposition: value => excluded.decks.has(hash(value)),
  })
  auditPlans(plans, { seeds: [], compositions: [] })
  const roster = plans.train.pool.map(m => m.deck)
  const byId = new Map(roster.map((deck, index) => [deck.id, index]))
  const seats = seatPlan(config.players, pairs, deriveSeed(seed, SEAT_STREAM))
  const fixtures = plans.train.schedule.map(({ deckIds, ...fixture }, i) => ({
    ...fixture, a: byId.get(deckIds[0])!, b: byId.get(deckIds[1])!, seats: seats[i],
  }))
  const eligible = sources(fixtures).filter(s => s.split === TRAINING_SPLIT.TRAIN)

  return { seed, roster, fixtures, eligible: eligible.map(s => s.matchId), exclusions: excluded.digest }
}

export type Plan = ReturnType<typeof schedule>
export type Offer = { seed: number; matchId: number; step: number; cell: string; alternative: number; proposer: string;
  original: number; randomState: number; probabilities: number[] }

// A seed may supply several cells but may be assigned to only one of them.
export function balance(offers: Offer[], count: number, prior: Record<string, number>, seed: number) {
  const byCell = groupsOf(offers, o => o.cell)
  const cells = CELLS.slice()
  shuffle({ randomState: seed }, cells)
  const slots = cells.flatMap(cell => {
    const available = Math.min(count, byCell.get(cell)?.length ?? 0)

    return Array.from({ length: available }, (_, i) => ({ cell, priority: prior[cell] + i }))
  }).sort((a, b) => a.priority - b.priority)
  const assigned = new Map<number, number>()
  const picks = new Map<number, Offer>()

  function place(slot: number, seen: Set<number>): boolean {
    for (const offer of byCell.get(slots[slot].cell) ?? []) {
      if (seen.has(offer.seed)) continue
      seen.add(offer.seed)
      const prev = assigned.get(offer.seed)
      if (prev !== undefined && !place(prev, seen)) continue
      assigned.set(offer.seed, slot)
      picks.set(slot, offer)

      return true
    }

    return false
  }

  for (const slot of slots.keys()) {
    if (picks.size === count) break
    place(slot, new Set())
  }

  return [...picks.values()]
}
