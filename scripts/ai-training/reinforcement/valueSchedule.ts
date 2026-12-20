import { TRAINING_SPLIT } from '../../../src/constants/ai/learning.ts'
import { shuffle } from '../../../src/game/battle/random.ts'
import { pairedPool } from '../diversity/pool.ts'
import { splitForSeed } from '../extract.ts'
import { deriveSeed } from '../policy/seeds.ts'

export const VALUE_PHASE = 'ppo-value'
const SCHEDULE_SEED = 20261220
const PAIRS = { [TRAINING_SPLIT.TRAIN]: 64, [TRAINING_SPLIT.VALIDATION]: 16, [TRAINING_SPLIT.TEST]: 32 }

// Round-robin pairings keep both opening orders and both seats in the same split.
// A deck can recur across splits, but its matchup with a particular opponent cannot.
export function valueSchedule(size: number, excluded: number[], trainingRepeat = 0, holdout = false) {
  if (!Number.isSafeInteger(trainingRepeat) || trainingRepeat < 0) throw new Error('Invalid training repeat')
  if (holdout && trainingRepeat) throw new Error('Independent evaluation cannot use a training repeat')
  const order = Array.from({ length: size }, (_, i) => i)
  const used = new Set(excluded)
  const required = Object.values(PAIRS).reduce((n, m) => n + m, 0) + (holdout ? PAIRS.test : 0)
  if (size % 2 || size * (size - 1) / 2 < required) throw new Error('Need an even pool with enough distinct pairs')
  shuffle({ randomState: SCHEDULE_SEED }, order)
  let index = 0

  function nextSeed(split: string) {
    let salt = 0
    let seed: number
    do {
      seed = deriveSeed(SCHEDULE_SEED, index, salt++)
    } while (!seed || used.has(seed) || splitForSeed(seed) !== split)
    used.add(seed)
    index++

    return seed
  }

  function block(split: string, count: number) {
    return Array.from({ length: count }, () => {
      const slot = index % (size / 2)
      if (index && !slot) order.splice(1, 0, order.pop()!)
      const a = order[slot]
      const b = order[size - 1 - slot]

      return { a, b, seed: nextSeed(split), split }
    })
  }
  const initial = Object.entries(PAIRS).flatMap(([split, count]) => block(split, count))
  if (holdout) return block(TRAINING_SPLIT.TEST, PAIRS.test)
  if (!trainingRepeat) return initial

  // Walk the entire seed prefix so independent workers cannot reuse a seed.
  let training = initial.filter(f => f.split === TRAINING_SPLIT.TRAIN)
  for (let repeat = 0; repeat < trainingRepeat; repeat++) {
    training = training.map(f => ({ ...f, seed: nextSeed(f.split) }))
  }

  return training
}

// Keep the same seeds, seats and parent matchups. Replace one deck per pair,
// rotating its variants and favoring the parent used less often so far.
export function pairedTraining(excluded: number[], repeat: number) {
  if (!repeat) throw new Error('Variants require a training-only repeat')
  const pool = pairedPool()
  const parents = pool.filter(m => !m.parent)
  const variants = parents.map(({ deck }) => pool.flatMap((m, i) => m.parent === deck.id ? [i] : []))
  const uses = parents.map(() => 0)
  const fixtures = valueSchedule(parents.length, excluded, repeat).map((fixture, index) => {
    const { a, b } = fixture
    const left = uses[a] === uses[b] ? index % 2 === 0 : uses[a] < uses[b]
    const parent = left ? a : b
    const choices = variants[parent]
    if (!choices.length) throw new Error('Missing paired deck variants')
    const replacement = choices[uses[parent]++ % choices.length]

    return { ...fixture, a: left ? replacement : a, b: left ? b : replacement, parents: [a, b] }
  })

  return { roster: pool.map(m => m.deck), fixtures }
}
