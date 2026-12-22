import { TRAINING_SPLIT } from '../../../src/constants/ai/learning.ts'
import { shuffle } from '../../../src/game/battle/random.ts'
import { splitForSeed } from '../extract.ts'
import { deriveSeed } from '../policy/seeds.ts'
import { valueSchedule } from './valueSchedule.ts'

export const PPO_PHASE = 'ppo-actor'
export const OPPONENT = { SELF: 'self', FROZEN: 'frozen', BEAM: 'beam', PRIOR: 'prior' } as const
const FIRST_POLICY_REPEAT = 4
const MIX_SEED = 2091763
const SELF_PAIRS = 34
const BEAM_PAIRS = 10
const PRIOR_PAIRS = 16
const LATER_SELF_PAIRS = 26
const EVALUATION_SEED = 467250

export type PolicyFixture = ReturnType<typeof valueSchedule>[number] & {
  opponent: typeof OPPONENT[keyof typeof OPPONENT]
  owner?: 0 | 1
}

// Evaluate every opponent on the same held-out matchups, alternating the learner's deck.
export function criticSchedule(size: number, excluded: number[], generation: number, reverse = false): PolicyFixture[] {
  const reserved = [...valueSchedule(size, excluded), ...valueSchedule(size, excluded, 0, true)]
    .filter(f => f.split !== TRAINING_SPLIT.TRAIN)
  const used = new Set([...excluded, ...reserved.map(f => f.seed)])

  function nextSeed(index: number, i: number, split: string) {
    let salt = 0
    let seed: number
    do {
      seed = deriveSeed(EVALUATION_SEED, generation, index, i, salt++)
    } while (!seed || used.has(seed) || splitForSeed(seed) !== split)
    used.add(seed)

    return seed
  }

  // Reserve the first leg's seeds before drawing the reverse leg.
  function leg(mirrored: boolean) {
    const fixtures: PolicyFixture[] = []
    reserved.forEach(({ a, b, split }, index) => {
      if (mirrored && split !== TRAINING_SPLIT.TEST) return
      const owner = (index % 2 === 0) !== mirrored ? 0 : 1
      Object.values(OPPONENT).forEach((opponent, i) => {
        fixtures.push({ a, b, split, seed: nextSeed(index, i, split), opponent, owner })
      })
    })

    return fixtures
  }
  const first = leg(false)

  return reverse ? leg(true) : first
}

// Walk a shuffled ring of unordered pairs, excluding all critic evaluation matchups.
function rotation(size: number, excluded: number[], offset: number, count: number) {
  const key = (a: number, b: number) => Math.min(a, b) * size + Math.max(a, b)
  const blocked = new Set([...valueSchedule(size, excluded), ...valueSchedule(size, excluded, 0, true)]
    .filter(f => f.split !== TRAINING_SPLIT.TRAIN).map(f => key(f.a, f.b)))
  const pairs: { a: number; b: number }[] = []
  for (let a = 0; a < size; a++) {
    for (let b = a + 1; b < size; b++) {
      if (!blocked.has(key(a, b))) pairs.push({ a, b })
    }
  }
  if (pairs.length < count) throw new Error('Insufficient distinct training matchups')
  const rng = { randomState: MIX_SEED }
  shuffle(rng, pairs)

  return Array.from({ length: count }, (_, i) => pairs[(offset + i) % pairs.length])
}

export function policySchedule(size: number, excluded: number[], generation = 1, rotate = false, count?: number): PolicyFixture[] {
  if (!Number.isSafeInteger(generation) || generation < 1) throw new Error('Invalid policy generation')
  const full = valueSchedule(size, excluded, FIRST_POLICY_REPEAT + generation - 1)
  if (count !== undefined && (!Number.isSafeInteger(count) || count < 1 || count > full.length)) {
    throw new Error('Expected 1 to ' + full.length + ' training pairs')
  }
  const pairs = full.slice(0, count ?? full.length)
  const quota = (n: number) => Math.round(n * pairs.length / full.length)
  const self = generation === 1 ? SELF_PAIRS : LATER_SELF_PAIRS
  const prior = generation === 1 ? 0 : PRIOR_PAIRS
  const opponents = pairs.map((_, i) => {
    if (i < quota(self)) return OPPONENT.SELF
    if (i < quota(self + BEAM_PAIRS)) return OPPONENT.BEAM
    if (i < quota(self + BEAM_PAIRS + prior)) return OPPONENT.PRIOR

    return OPPONENT.FROZEN
  })
  shuffle({ randomState: MIX_SEED + generation - 1 }, opponents)
  const decks = rotate ? rotation(size, excluded, (generation - 1) * pairs.length, pairs.length) : pairs
  const seats = new Map<PolicyFixture['opponent'], 0 | 1>()
  if (pairs.length < full.length) {
    let first: 0 | 1 = generation % 2 === 0 ? 1 : 0
    for (const opponent of Object.values(OPPONENT)) {
      seats.set(opponent, first)
      if (opponents.filter(o => o === opponent).length % 2) first = first === 0 ? 1 : 0
    }
  }
  const assignments = pairs.map((_, i) => i % 2)
  shuffle({ randomState: MIX_SEED + generation }, assignments)

  return pairs.map((game, i) => {
    const opponent = opponents[i]
    if (!rotate) return { ...game, opponent }
    const owner = seats.get(opponent) ?? 0
    seats.set(opponent, owner === 0 ? 1 : 0)
    const { a, b } = decks[i]
    const swap = assignments[i] === 1

    return { ...game, a: swap ? b : a, b: swap ? a : b, opponent, owner }
  })
}
