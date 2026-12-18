import { OUTCOME_VALUE } from '../../../src/constants/ai/learning.ts'
import type { BattleState } from '../../../src/game/battle/types.ts'
import { continueRollout, PAIRED_SEEDS, sampleWorld } from '../policy/rollout.ts'
import { deriveSeed, rolloutSeeds } from '../policy/seeds.ts'
import { confirmedPairs } from '../policy/selection.ts'
import { follow, type Policy } from './proposals.ts'
import { CATEGORY, type Category } from './signals.ts'
import { ANALYZED } from './source.ts'
import type { Comparison } from './screen.ts'

export const VERDICT = {
  PROVEN: 'proven', PREFERRED: 'preferred', INCONCLUSIVE: 'inconclusive', INVALID: 'invalid',
} as const
const CONFIRMATION_SEEDS = 12
const MINIMUM_GAP = 1 / PAIRED_SEEDS
const NEXT_OWN_TURN = 2
type Batch = { seeds: number[]; scores: number[][] }
type Metric = (position: BattleState, policy: Policy, turn: number) => number

function finalScore(state: BattleState) {
  if (!state.result) throw new Error('Missing terminal result')
  if (state.result.winner === null) return OUTCOME_VALUE.DRAW

  return state.result.winner === ANALYZED ? OUTCOME_VALUE.WIN : OUTCOME_VALUE.LOSS
}

const victory: Metric = (position, policy) => finalScore(continueRollout(position, policy))
const survive: Metric = (position, policy, turn) => {
  const end = continueRollout(position, policy, turn + NEXT_OWN_TURN)

  return end.result ? finalScore(end) : OUTCOME_VALUE.WIN
}

// A trade is compared after the opponent has a chance to respond. A terminal
// result takes precedence over the material balance of a nonterminal board.
const exchange: Metric = (position, policy, turn) => {
  const end = continueRollout(position, policy, turn + NEXT_OWN_TURN)
  if (end.result) return finalScore(end)
  const [own, enemy] = end.players.map(p => p.board.filter(Boolean).length)

  return OUTCOME_VALUE.DRAW + (own - enemy) / (2 * (end.players[ANALYZED].board.length + 1))
}

const METRICS: Record<Exclude<Category, typeof CATEGORY.LETHAL>, Metric> = {
  [CATEGORY.TRADE]: exchange,
  [CATEGORY.SURVIVAL]: survive,
  [CATEGORY.ORDER]: victory,
  [CATEGORY.MANA]: victory,
  [CATEGORY.BOARD]: victory,
  [CATEGORY.HAND]: victory,
  [CATEGORY.COMBO]: victory,
  [CATEGORY.TARGET]: victory,
}

export function judgeBatches(first: number[][], second?: number[][]) {
  const positive = (rows: number[][]) => rows.reduce((sum, [a, b]) => sum + b - a, 0) >= MINIMUM_GAP * rows.length
  if (first.length !== PAIRED_SEEDS || !positive(first)) return VERDICT.INCONCLUSIVE
  if (!second) return
  if (second.length !== CONFIRMATION_SEEDS || !confirmedPairs(first, second).length || !positive(second)) {
    return VERDICT.INCONCLUSIVE
  }

  return VERDICT.PREFERRED
}

export function validate(state: BattleState, item: Comparison, first: Policy, second: Policy) {
  const batches: Batch[] = []
  if (item.category === CATEGORY.LETHAL) {
    if (!item.proof) throw new Error('Missing lethal witness')

    return { verdict: VERDICT.PROVEN, batches }
  }
  const metric = METRICS[item.category]
  const random = { randomState: deriveSeed(item.seed, item.step) }
  const used = new Set([item.seed])
  const lines = [item.original ?? [item.chosen], item.line ?? [item.alternative]]
  for (const policy of [first, second]) {
    const seeds = rolloutSeeds(random, batches.length ? CONFIRMATION_SEEDS : PAIRED_SEEDS, used)
    const batch: Batch = { seeds, scores: [] }
    batches.push(batch)
    for (const seed of seeds) {
      const start = sampleWorld(state, seed)
      const [left, right] = lines.map(line => follow(start, line))
      if (!left || !right) return { verdict: VERDICT.INVALID, batches }
      const a = metric(left, policy, state.turn)
      const b = metric(right, policy, state.turn)
      batch.scores.push(item.category === CATEGORY.TRADE
        ? [Number(a > b), Number(b > a)] : [a, b])
    }
    const verdict = judgeBatches(batches[0].scores, batches[1]?.scores)
    if (verdict) return { verdict, batches }
  }
  throw new Error('Incomplete paired verification')
}
