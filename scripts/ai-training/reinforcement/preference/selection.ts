import assert from 'node:assert/strict'
import { TRAINING_SPLIT } from '../../../../src/constants/ai/learning.ts'
import { deriveSeed } from '../../policy/seeds.ts'
import type { compactRecord } from '../replay.ts'

const SEED = 62031
const START_TURNS = 14
const MIN_SECOND = 0.20
const MIN_MASS = 0.70
const EXPLORE_EVERY = 5
const MIN_EXPLORATION = 0.05
const VALIDATE_EVERY = 5
type Decision = ReturnType<typeof compactRecord>['decisions'][number]
type Fixture = { seed: number; split: string; a: number; b: number; tier: string }

// Randomly order training fixtures and select one of the two starts before
// reading any trajectory. A fixture can never contribute to both partitions.
export function sources(fixtures: Fixture[], first = 0) {
  assert.ok(Number.isSafeInteger(first) && first >= 0 && first <= fixtures.length)
  assert.equal(new Set(fixtures.map(f => f.seed)).size, fixtures.length)
  return fixtures.flatMap((fixture, i) => {
    if (i < first || fixture.split !== TRAINING_SPLIT.TRAIN) return []
    const seed = deriveSeed(SEED, fixture.seed)
    const start = deriveSeed(seed, 1) % 2
    const split = deriveSeed(seed, 2) % VALIDATE_EVERY ? TRAINING_SPLIT.TRAIN : TRAINING_SPLIT.VALIDATION

    return [{ fixture, matchId: 2 * i + start + 1, start, split, rank: seed,
      turn: 1 + deriveSeed(seed, 3) % START_TURNS, explore: deriveSeed(seed, 4) % EXPLORE_EVERY === 0 }]
  }).sort((a, b) => a.rank - b.rank)
}

export type Source = ReturnType<typeof sources>[number]

export function contenders(row: Pick<Decision, 'turn' | 'sampled' | 'outOfTurn' | 'selected'>,
  probabilities: number[], source: Pick<Source, 'turn' | 'explore'>) {
  if (row.sampled || row.outOfTurn || row.turn < source.turn) return []
  const order = probabilities.map((_, i) => i).sort((i, j) => probabilities[j] - probabilities[i])
  const [first, second] = order
  if (second === undefined || probabilities[second] < MIN_SECOND ||
    probabilities[first] + probabilities[second] < MIN_MASS) return []

  const other = order.filter(i => i !== row.selected && probabilities[i] >= MIN_EXPLORATION)
  if (source.explore && other.length > 1) [other[0], other[1]] = [other[1], other[0]]

  return other
}

export function distinguishable(arms: number[][], selected: number, others: number[]) {
  return others.find(i => arms[i].some((v, j) => v !== arms[selected][j]))
}
