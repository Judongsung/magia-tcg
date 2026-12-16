import { createHash } from 'node:crypto'
import { isValidSeed, randomIndex } from '../../../src/game/battle/random.ts'

export const ROLLOUT_SEED_SCHEME = 'sha256-32-v1'
const SEED_RANGE = 2 ** 32

// Adjacent integer seeds can yield the same first draw. Consecutive states
// from the battle RNG would instead replay one sequence at different offsets.
export function deriveSeed(...parts: number[]) {
  return createHash('sha256').update(parts.join('/')).digest().readUInt32BE()
}

export function rolloutSeeds(random: { randomState: number }, count: number, used = new Set<number>()) {
  if (!random.randomState || !isValidSeed(random.randomState)) throw new Error('Invalid rollout RNG state')
  const seeds: number[] = []

  while (seeds.length < count) {
    const seed = deriveSeed(randomIndex(random, SEED_RANGE))
    if (!seed || used.has(seed)) continue
    used.add(seed)
    seeds.push(seed)
  }

  return seeds
}
