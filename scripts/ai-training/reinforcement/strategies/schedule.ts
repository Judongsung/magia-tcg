import assert from 'node:assert/strict'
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

export interface Settings {
  strategy: Strategy
  groupSize: number
  decks: DeckMode
  pairs: number
  temperature: number
  excluded: number[]
}

export function settings(strategy: string | undefined, decks: string = DECK_MODE.ORIGINAL, pairs = DEFAULT_PAIRS,
  temperature = DEFAULT_TEMPERATURE, excluded: number[] = []): Settings {
  if (strategy !== STRATEGY.PPO && strategy !== STRATEGY.GROUP) throw new Error('Expected --strategy ppo or group-relative')
  if (decks !== DECK_MODE.ORIGINAL && decks !== DECK_MODE.VARIED) throw new Error('Expected --decks original or varied')
  if (!Number.isSafeInteger(pairs) || pairs < 1) throw new Error('Expected a positive --pairs count')
  if (!Number.isFinite(temperature) || temperature <= 0) throw new Error('Expected positive --temperature')
  if (!Array.isArray(excluded) || !excluded.every(Number.isSafeInteger)) throw new Error('Expected JSON array of excluded seeds')

  return { strategy, groupSize: REPEATS[strategy], decks, pairs, temperature, excluded }
}

export function trainingSchedule(config: Settings, generation: number) {
  const checked = settings(config.strategy, config.decks, config.pairs, config.temperature, config.excluded)
  assertSameSettings(checked, config)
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
  const select = ({ strategy, decks, pairs, temperature, excluded, groupSize }: Settings) =>
    ({ strategy, decks, pairs, temperature, excluded, groupSize })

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
