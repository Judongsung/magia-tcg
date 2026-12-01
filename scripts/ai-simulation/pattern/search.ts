import type { EvaluationWeights } from '../../../src/constants/battle/ai.ts'

export type Key = keyof EvaluationWeights
export type Weights = Partial<EvaluationWeights>

export const PATTERN = {
  MOVE: 'move', CONTRACT: 'contract', EXPAND: 'expand', MORE_SEEDS: 'more-seeds', FLAT: 'flat', UNCERTAIN: 'uncertain',
} as const

const FLAT_ACTION_RATE = 0.1
const INITIAL_STEP = 1
const MIN_STEP = 0.125

export interface Evidence {
  delta: number
  bySeed: number[]
  changed: number
  games: number
}

export function neighbours(center: Weights, keys: readonly Key[], step: number) {
  return keys.flatMap(key => [-step, step].map(direction => {
    const value = center[key]! * 2 ** direction

    if (!Number.isFinite(value) || value <= 0) throw new Error(`Weight outside numeric range: ${key}`)

    return { key, value, weights: { ...center, [key]: value } }
  }))
}

export function nextStep(rows: Evidence[], widened: boolean, addedSeeds: boolean) {
  const best = rows.map((row, index) => ({ ...row, index }))
    .filter(row => {
      const wins = row.bySeed.filter(points => points > 0).length
      const confirmed = addedSeeds && row.bySeed.at(-1)! > 0 && wins > row.bySeed.length / 2

      return row.delta > 0 && wins >= 2 && (row.bySeed.every(points => points >= 0) || confirmed)
    })
    .sort((a, b) => b.delta - a.delta)[0]

  if (best) return { decision: PATTERN.MOVE, index: best.index }
  if (rows.every(row => row.changed <= row.games * FLAT_ACTION_RATE)) {
    return { decision: widened ? PATTERN.FLAT : PATTERN.EXPAND }
  }
  if (rows.some(row => row.bySeed.some(points => points > 0))) {
    return { decision: addedSeeds ? PATTERN.UNCERTAIN : PATTERN.MORE_SEEDS }
  }

  return { decision: PATTERN.CONTRACT }
}

export function searchPattern(initial: Weights, keys: readonly Key[], rounds: number,
  compare: (center: Weights, candidate: Weights, extraSeeds: boolean) => Evidence) {
  let center = { ...initial }
  let step = INITIAL_STEP
  let widened = false
  let addedSeeds = false
  const history = []

  for (let round = 1; round <= rounds && step >= MIN_STEP; round++) {
    const candidates = neighbours(center, keys, step).map(candidate => ({
      ...candidate, ...compare(center, candidate.weights, addedSeeds),
    }))
    const { decision, index } = nextStep(candidates, widened, addedSeeds)

    history.push({ round, center, step, extraSeeds: addedSeeds, candidates, decision, index })
    if (decision === PATTERN.MOVE) center = candidates[index!].weights
    else if (decision === PATTERN.CONTRACT) step /= 2
    else if (decision === PATTERN.EXPAND) {
      step *= 2
      widened = true
    } else if (decision === PATTERN.MORE_SEEDS) addedSeeds = true
    else break
  }

  return { selected: center, history }
}
