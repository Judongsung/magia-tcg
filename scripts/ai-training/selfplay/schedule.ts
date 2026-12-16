import { TRAINING_SPLIT } from '../../../src/constants/ai/learning.ts'
import { SIMULATION_SEED_STRIDE } from '../../../src/constants/aiSimulation.ts'
import { shuffle } from '../../../src/game/battle/random.ts'
import { splitForSeed } from '../extract.ts'
import type { Fixture } from './game.ts'

// A fixture plays both opening orders. Fill the least represented matchups
// first, preserving all earlier samples and the original held-out games.
export function extendSchedule(schedule: Fixture[], decks: string[], games: number, reserved: Set<number>) {
  const previous = schedule.filter(row => row.split === TRAINING_SPLIT.TRAIN)
  const count = games / 2 - previous.length
  if (!Number.isSafeInteger(count) || count <= 0 || !previous.length || decks.length < 2) {
    throw new Error('Expected an even training size larger than the existing sample')
  }

  const pairs = decks.flatMap((a, i) => decks.slice(i + 1).map(b => ({
    a, b, count: previous.filter(({ deckIds }) => deckIds.includes(a) && deckIds.includes(b)).length,
  })))
  let seed = Math.max(...schedule.map(row => row.seed))
  const random = { randomState: seed }
  const extra: Fixture[] = []
  while (extra.length < count) {
    const minimum = Math.min(...pairs.map(pair => pair.count))
    const round = pairs.filter(pair => pair.count === minimum)
    shuffle(random, round)
    for (const pair of round) {
      do {
        seed += SIMULATION_SEED_STRIDE
      } while (reserved.has(seed) || splitForSeed(seed) !== TRAINING_SPLIT.TRAIN)
      const deckIds: [string, string] = [pair.a, pair.b]
      shuffle(random, deckIds)
      extra.push({ seed, deckIds, split: TRAINING_SPLIT.TRAIN })
      pair.count++
      if (extra.length === count) break
    }
  }

  return extra
}
