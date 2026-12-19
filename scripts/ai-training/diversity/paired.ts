import assert from 'node:assert/strict'
import { TRAINING_SPLIT } from '../../../src/constants/ai/learning.ts'
import { shuffle } from '../../../src/game/battle/random.ts'
import { splitForSeed } from '../extract.ts'
import { deriveSeed } from '../policy/seeds.ts'
import type { Member } from './pool.ts'

const PLAN_SEED = 20261219
const TRAIN_PAIRS = 600
const HOLDOUT_PAIRS = 15
const SEATS = 2

// Each offset gives every parent a turn as the replacement side. The opposite
// offset later replaces the other parent in the same matchup.
function opponents(ids: string[], rng: { randomState: number }) {
  const pairs: [string, string][] = []
  const offsets = Array.from({ length: ids.length - 1 }, (_, i) => i + 1)
  shuffle(rng, offsets)
  for (const offset of offsets) {
    for (const [i, id] of ids.entries()) pairs.push([id, ids[(i + offset) % ids.length]])
  }

  return pairs
}

export function pairedSchedule(pool: Member[], excluded: ReadonlySet<number>) {
  const parents = pool.filter(m => !m.parent).map(m => m.deck.id)
  assert.ok(parents.length > 1)
  const variants = new Map(parents.map(id => [id, pool.filter(m => m.parent === id).map(m => m.deck.id)]))
  const used = new Set(excluded)
  const rng = { randomState: PLAN_SEED }
  const counts = new Map<string, number>()
  const schedule = []
  let nonce = 0

  for (const split of Object.values(TRAINING_SPLIT)) {
    const training = split === TRAINING_SPLIT.TRAIN
    const size = training ? TRAIN_PAIRS : HOLDOUT_PAIRS
    const pairs = []
    while (pairs.length < size) {
      shuffle(rng, parents)
      const block = opponents(parents, rng).slice(0, size - pairs.length)
      shuffle(rng, block)
      pairs.push(...block)
    }

    for (const [parent, other] of pairs) {
      let seed: number
      do {
        seed = deriveSeed(PLAN_SEED, nonce++)
      } while (!seed || used.has(seed) || splitForSeed(seed) !== split)
      used.add(seed)
      const side: number = schedule.length % SEATS
      const base = side ? [other, parent] : [parent, other]
      const varied = base.slice()
      if (training) {
        const choices = variants.get(parent)!
        assert.ok(choices.length)
        const index = counts.get(parent) ?? 0
        varied[side] = choices[index % choices.length]
        counts.set(parent, index + 1)
      }
      schedule.push({ split, seed, side, base, varied })
    }
  }

  return schedule
}
