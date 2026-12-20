import { deriveSeed } from '../policy/seeds.ts'
import type { Trajectory } from './trajectory.ts'

export const REPLAY = { OFF: 'off', FULL: 'full' } as const
export const COMPACT_FILE = 'matches.jsonl'
export const TRAJECTORY_FILE = 'games.jsonl'
const PERCENT = 100
const SAMPLE_SEED = 761041

// Select before collection, independent of the outcome, worker order and battle RNG.
export function replayIndices(mode: string, generation: number, games: number) {
  const indices = Array.from({ length: games }, (_, i) => i)
  if (mode === REPLAY.FULL) return new Set(indices)
  if (mode === REPLAY.OFF) return new Set<number>()
  const rate = Number(mode)
  if (!Number.isInteger(rate) || rate <= 0 || rate > PERCENT) {
    throw new Error('Expected --replay off, full or an integer percentage from 1 to 100')
  }
  const count = Math.max(1, Math.round(games * rate / PERCENT))
  const rank = (i: number) => deriveSeed(SAMPLE_SEED, generation, i)
  indices.sort((a, b) => rank(a) - rank(b))

  return new Set(indices.slice(0, count))
}

export function compactRecord(record: Trajectory) {
  const decisions = record.decisions.map(({ rows: _rows, entities: _entities, ...decision }) => decision)

  return { ...record, decisions }
}
