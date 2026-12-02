import type { EvaluationWeights } from '../../../src/constants/battle/ai.ts'

export type Key = keyof EvaluationWeights
export type Weights = Partial<EvaluationWeights>

export const PATTERN_METHOD = { COORDINATE: 'coordinate', PAIRWISE: 'pairwise' } as const
export type PatternMethod = typeof PATTERN_METHOD[keyof typeof PATTERN_METHOD]

export const PATTERN = {
  MOVE: 'move', CONTRACT: 'contract', EXPAND: 'expand', MORE_SEEDS: 'more-seeds', FLAT: 'flat',
} as const

const FLAT_ACTION_RATE = 0.1
const INITIAL_STEP = 1
const MIN_STEP = 0.125
// A screening threshold for proposals. Promotion still needs independent validation.
const MIN_POINT_GAIN = 2
const MIN_IMPROVED_SHARE = 2 / 3

export interface Evidence {
  delta: number
  better: number
  worse: number
  changed: number
  games: number
  tacticalRegressions?: number
}

export function neighbours(center: Weights, keys: readonly Key[], step: number) {
  return keys.flatMap(key => [-step, step].map(direction => {
    const value = center[key]! * 2 ** direction

    if (!Number.isFinite(value) || value <= 0) throw new Error(`Weight outside numeric range: ${key}`)

    return { key, value, weights: { ...center, [key]: value } }
  }))
}

type AxisProbe = ReturnType<typeof neighbours>[number] & Evidence

// Poll one pair per round. Prefer axes with the largest gain, then the most changed games.
// Try all four directions: two individually neutral moves may work only together.
function jointNeighbours(axes: AxisProbe[]) {
  const ranked = [...axes].sort((a, b) => b.delta - a.delta || b.changed - a.changed)
  const [first, second] = new Set(ranked.map(probe => probe.key))

  if (!second) return []

  return axes.filter(probe => probe.key === first).flatMap(a =>
    axes.filter(probe => probe.key === second).map(b => ({
      keys: [first, second], weights: { ...a.weights, [second]: b.value },
    })))
}

export function nextStep(rows: Evidence[], widened: boolean, addedSeeds: boolean) {
  const best = rows.map((row, index) => ({ ...row, index }))
    .filter(row => {
      const different = row.better + row.worse

      return !row.tacticalRegressions && row.delta >= MIN_POINT_GAIN && row.better >= different * MIN_IMPROVED_SHARE
    })
    .sort((a, b) => b.delta - a.delta)[0]

  if (best) return { decision: PATTERN.MOVE, index: best.index }
  if (rows.every(row => row.changed <= row.games * FLAT_ACTION_RATE)) {
    return { decision: widened ? PATTERN.FLAT : PATTERN.EXPAND }
  }
  if (!addedSeeds && rows.some(row => row.better > 0)) {
    return { decision: PATTERN.MORE_SEEDS }
  }

  return { decision: PATTERN.CONTRACT }
}

export function searchPattern(initial: Weights, keys: readonly Key[], rounds: number,
  compare: (center: Weights, candidate: Weights, extraSeeds: boolean) => Evidence,
  method: PatternMethod = PATTERN_METHOD.COORDINATE) {
  let center = { ...initial }
  let step = INITIAL_STEP
  let widened = false
  let addedSeeds = false
  let round = 1
  const history = []

  while (round <= rounds && step >= MIN_STEP) {
    const axes = neighbours(center, keys, step).map(candidate => ({
      ...candidate, ...compare(center, candidate.weights, addedSeeds),
    }))
    const joint = method === PATTERN_METHOD.PAIRWISE ? jointNeighbours(axes) : []
    const candidates = [...axes, ...joint.map(candidate => ({
      ...candidate, ...compare(center, candidate.weights, addedSeeds),
    }))]
    const { decision, index } = nextStep(candidates, widened, addedSeeds)

    history.push({ round, center, step, extraSeeds: addedSeeds, candidates, decision, index })
    if (decision === PATTERN.MORE_SEEDS) {
      addedSeeds = true
      continue
    }

    if (decision === PATTERN.MOVE) center = candidates[index!].weights
    else if (decision === PATTERN.CONTRACT) step /= 2
    else if (decision === PATTERN.EXPAND) {
      step *= 2
      widened = true
    } else break

    round++
  }

  return { method, selected: center, history }
}
