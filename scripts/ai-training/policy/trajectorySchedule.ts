import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { TRAINING_SPLIT } from '../../../src/constants/ai/learning.ts'
import { SIMULATION_SEED_STRIDE } from '../../../src/constants/aiSimulation.ts'
import { splitForSeed } from '../extract.ts'

// Reserve actual logged seeds and check the entire range before starting a long run.
export function trajectorySchedule(source: string, excluded: string[], firstSeed: number, deckCount: number) {
  const reserved = new Set<number>()
  const seen = new Set<string>()
  for (const split of Object.values(TRAINING_SPLIT)) {
    for (const line of readFileSync(join(source, split + '.jsonl'), 'utf8').trim().split('\n')) {
      const { seed, hash } = JSON.parse(line)
      if (!hash || seen.has(hash) || splitForSeed(seed) !== split) throw new Error('Invalid trajectory source: ' + hash)
      reserved.add(seed)
      seen.add(hash)
    }
  }
  for (const path of excluded) {
    const comparison = JSON.parse(readFileSync(path, 'utf8'))
    for (const pair of comparison.schedule) for (const seed of pair.seeds) reserved.add(seed)
  }

  let seed = firstSeed
  function next(split: string) {
    while (splitForSeed(seed) !== split || reserved.has(seed)) seed += SIMULATION_SEED_STRIDE
    reserved.add(seed)

    return seed
  }

  const { TRAIN, VALIDATION } = TRAINING_SPLIT
  const seeds = Array.from({ length: deckCount * (deckCount - 1) / 2 }, () => [next(TRAIN), next(TRAIN), next(VALIDATION)])

  return { seen, seeds }
}
