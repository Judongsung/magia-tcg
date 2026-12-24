import assert from 'node:assert/strict'
import { coverageBudget, coverageParents, coveragePlan } from '../../diversity/coverage.ts'
import { ARM, trainingPool } from '../../diversity/pool.ts'
import { deriveSeed } from '../../policy/seeds.ts'
import { policySchedule } from '../policySchedule.ts'
import { DECK_MODE, DECK_STRATEGIES, type DeckMode } from './decks.ts'

export const STRATEGY = { PPO: 'ppo', GROUP: 'group-relative' } as const
export type Strategy = typeof STRATEGY[keyof typeof STRATEGY]
const REPEATS = { [STRATEGY.PPO]: 1, [STRATEGY.GROUP]: 4 }
export const STARTS = [0, 1] as const
const DEFAULT_PAIRS = 16
const DEFAULT_TEMPERATURE = 0.5
const COVERAGE_SEED = 62031
type Reservations = { seeds: number[]; compositions: string[]; runSeed?: number }

export interface Settings {
  strategy: Strategy
  groupSize: number
  decks: DeckMode
  pairs: number
  temperature: number
  excluded: number[]
  reserved?: string[]
  runSeed?: number
}

export function settings(strategy: string | undefined, decks: string = DECK_MODE.ORIGINAL, pairs = DEFAULT_PAIRS,
  temperature = DEFAULT_TEMPERATURE, exclusions: number[] | Reservations = []): Settings {
  if (strategy !== STRATEGY.PPO && strategy !== STRATEGY.GROUP) throw new Error('Expected --strategy ppo or group-relative')
  if (decks !== DECK_MODE.ORIGINAL && decks !== DECK_MODE.VARIED && decks !== DECK_MODE.COVERAGE) {
    throw new Error('Expected --decks original, varied or coverage')
  }
  if (!Number.isSafeInteger(pairs) || pairs < 1) throw new Error('Expected a positive --pairs count')
  if (!Number.isFinite(temperature) || temperature <= 0) throw new Error('Expected positive --temperature')
  const excluded = Array.isArray(exclusions) ? exclusions : exclusions?.seeds
  if (!Array.isArray(excluded) || !excluded.every(Number.isSafeInteger)) throw new Error('Expected JSON array of excluded seeds')
  const base: Settings = { strategy, groupSize: REPEATS[strategy], decks, pairs, temperature, excluded }
  if (decks === DECK_MODE.COVERAGE) {
    if (Array.isArray(exclusions)) throw new Error('Coverage requires reserved seeds and compositions')
    const { compositions, runSeed = COVERAGE_SEED } = exclusions
    assert.ok(Number.isSafeInteger(runSeed) && Array.isArray(compositions) && compositions.every(s => typeof s === 'string'))

    return { ...base, reserved: compositions, runSeed }
  }
  if (!Array.isArray(exclusions)) throw new Error('Expected an array of excluded seeds')

  return base
}

export function trainingSchedule(config: Settings, generation: number) {
  const exclusions = config.reserved ? { seeds: config.excluded, compositions: config.reserved, runSeed: config.runSeed } : config.excluded
  const checked = settings(config.strategy, config.decks, config.pairs, config.temperature, exclusions)
  assertSameSettings(checked, config)
  if (config.decks === DECK_MODE.COVERAGE) {
    const mix = policySchedule(coverageParents().length, config.excluded, generation, true, config.pairs)
    const { train } = coveragePlan(config.excluded, coverageBudget(config.pairs), { validation: 0, test: 0 },
      config.reserved, deriveSeed(checked.runSeed!, generation))
    const roster = train.pool.map(member => member.deck)
    const positions = new Map(roster.map((deck, i) => [deck.id, i]))
    const fixtures = train.schedule.map(({ deckIds, seed, split, tier }, i) => ({
      seed, split, tier, a: positions.get(deckIds[0])!, b: positions.get(deckIds[1])!,
      opponent: mix[i].opponent, owner: mix[i].owner,
    }))

    return { roster, fixtures }
  }
  const parents = trainingPool(ARM.BASE).map(member => member.deck)
  const fixtures = policySchedule(parents.length, config.excluded, generation, true, config.pairs)

  return DECK_STRATEGIES[config.decks](parents, fixtures, generation)
}

export function assertSchedule(plan: Settings & { generation: number; roster: unknown; fixtures: unknown }) {
  const expected = trainingSchedule(plan, plan.generation)
  assert.deepEqual(plan.fixtures, expected.fixtures)
  assert.deepEqual(plan.roster, JSON.parse(JSON.stringify(expected.roster)))
}

export function assertSameSettings(first: Settings, previous: Settings) {
  const select = ({ strategy, decks, pairs, temperature, excluded, groupSize, reserved, runSeed }: Settings) =>
    ({ strategy, decks, pairs, temperature, excluded, groupSize, reserved, runSeed })

  assert.deepEqual(select(first), select(previous), 'Training settings changed between generations')
}

// Replica zero keeps the original sampling stream. No replica changes the battle seed.
export function sampleSeed(seed: number, replica: number) {
  return replica ? deriveSeed(seed, replica) : seed
}

export function gamePosition(index: number, groupSize: number) {
  const pair = Math.floor(index / STARTS.length)

  return { fixture: Math.floor(pair / groupSize), replica: pair % groupSize, startingPlayer: STARTS[index % STARTS.length] }
}
