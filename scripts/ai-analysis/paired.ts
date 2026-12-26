import { randomIndex } from '../../src/game/battle/random.ts'
import type { MatchAnalysis } from './compare.ts'

type ScoreRow = Pick<MatchAnalysis, 'tier' | 'opponent' | 'seed' | 'deckIds' | 'owner' | 'startingPlayer'
  | 'before' | 'after' | 'branch'>

const RESAMPLES = 20000
const BOOTSTRAP_SEED = 62031
const TAIL = .025

export const sum = (values: number[]) => values.reduce((s, x) => s + x, 0)
export const average = (values: number[]) => values.length ? sum(values) / values.length : null

export function groupBy<T>(rows: T[], key: (row: T) => string) {
  const groups: Record<string, T[]> = Object.create(null)
  for (const row of rows) (groups[key(row)] ??= []).push(row)

  return groups
}

// Resample entire fixtures, preserving starts and seats within each deck/seed pair.
export function interval(rows: ScoreRow[]) {
  const rng = { randomState: BOOTSTRAP_SEED }
  const tiers = Object.values(groupBy(rows, row => row.tier)).map(group => {
    const blocks = groupBy(group, row => JSON.stringify([row.seed, ...row.deckIds.toSorted()]))

    return Object.values(blocks).map(block => ({ score: sum(block.map(r => r.after - r.before)), n: block.length }))
  })
  const deltas = Array.from({ length: RESAMPLES }, () => {
    let score = 0, count = 0
    for (const blocks of tiers) for (let i = 0; i < blocks.length; i++) {
      const block = blocks[randomIndex(rng, blocks.length)]
      score += block.score
      count += block.n
    }

    return score / count
  }).sort((a, b) => a - b)

  return [deltas[Math.floor(TAIL * RESAMPLES)], deltas[Math.ceil((1 - TAIL) * RESAMPLES) - 1]]
}

export function statistics(rows: ScoreRow[]) {
  const gain = rows.filter(r => r.after > r.before).length
  const drop = rows.filter(r => r.after < r.before).length
  const changed = rows.filter(r => r.branch).length
  const before = sum(rows.map(r => r.before))
  const after = sum(rows.map(r => r.after))

  return { games: rows.length, before, after, gain, drop, changed, sameScoreChanged: changed - gain - drop,
    delta: (after - before) / rows.length }
}

function pairedStarts(rows: ScoreRow[]) {
  const pairs = groupBy(rows, row => JSON.stringify([row.tier, row.opponent, row.seed, row.deckIds, row.owner]))
  const gaps: ScoreRow[] = []

  for (const pair of Object.values(pairs)) {
    const first = pair.find(r => r.owner === r.startingPlayer)
    const second = pair.find(r => r.owner !== r.startingPlayer)
    if (pair.length !== 2 || !first || !second) return null
    gaps.push({ ...first, before: first.before - second.before, after: first.after - second.after })
  }

  return gaps
}

// Pairs must share both ordered decks and the evaluated seat. Keep both starts
// in the same bootstrap draw when estimating the change in the first-player gap.
export function byStart(rows: ScoreRow[]) {
  const gaps = pairedStarts(rows)
  if (!gaps?.length) return null
  const first = rows.filter(r => r.startingPlayer === r.owner)
  const second = rows.filter(r => r.startingPlayer !== r.owner)
  const before = sum(gaps.map(g => g.before)) / gaps.length
  const after = sum(gaps.map(g => g.after)) / gaps.length

  return {
    first: { ...statistics(first), interval: interval(first) },
    second: { ...statistics(second), interval: interval(second) },
    gap: { before, after, delta: after - before, interval: interval(gaps) },
  }
}

export const SCREEN = {
  UNPAIRED: 'unpaired', SECOND_DROP: 'second-drop', TACTIC_LOSS: 'tactic-loss', NO_GAIN: 'no-gain',
  CANDIDATE: 'candidate',
} as const

// Screening only. A nonnegative point estimate does not prove non-inferiority.
export function screenCandidate(starts: ReturnType<typeof byStart>, missed: number) {
  if (!starts) return SCREEN.UNPAIRED
  if (missed > 0) return SCREEN.TACTIC_LOSS
  if (starts.second.delta < 0) return SCREEN.SECOND_DROP
  if (starts.first.delta + starts.second.delta <= 0) return SCREEN.NO_GAIN

  return SCREEN.CANDIDATE
}
