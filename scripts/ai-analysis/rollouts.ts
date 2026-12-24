import { createHash } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import type { BattleState } from '../../src/game/battle/types.ts'
import { pairedOutcomes } from '../ai-training/policy/rollout.ts'
import { rolloutSeeds } from '../ai-training/policy/seeds.ts'
import type { Branch, MatchAnalysis } from './compare.ts'

const ROLLOUT_SEED = 62031

export function priority(row: MatchAnalysis) {
  const key = [ROLLOUT_SEED, row.opponent, row.deckIds, row.seed, row.owner, row.startingPlayer, row.branch!.step]

  return createHash('sha256').update(JSON.stringify(key)).digest('hex')
}

export function sampleBranches<T extends { state: BattleState; row: MatchAnalysis }>(samples: T[]) {
  // Pending choices can be shared graphs with bigint counts. Compare them
  // directly and only within a deal, without serializing or expanding the graph.
  const seen = new Map<number, T[]>()

  return samples.map(sample => ({ ...sample, rank: priority(sample.row) }))
    .sort((a, b) => a.rank.localeCompare(b.rank)).filter(sample => {
      const { state, row: { seed, branch } } = sample
      const deal = seen.get(seed) ?? []
      if (deal.some(prior => isDeepStrictEqual(prior.row.branch?.a, branch?.a) &&
        isDeepStrictEqual(prior.row.branch?.b, branch?.b) && isDeepStrictEqual(prior.state, state))) return false
      deal.push(sample)
      seen.set(seed, deal)

      return true
    })
}

export function counterfactual(state: BattleState, branch: Branch, rank: string, count: number,
  choose: Parameters<typeof pairedOutcomes>[3]) {
  const seeds = rolloutSeeds({ randomState: parseInt(rank.slice(0, 8), 16) || ROLLOUT_SEED }, count)
  const outcomes = pairedOutcomes(state, [branch.a, branch.b], seeds, choose)
  const average = (index: number) => outcomes.reduce((sum, pair) => sum + pair[index], 0) / count

  return { seeds, outcomes, a: average(0), b: average(1) }
}
