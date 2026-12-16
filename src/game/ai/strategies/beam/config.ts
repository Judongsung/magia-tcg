import type { EvaluationWeights } from '../../../../constants/battle/ai.ts'
import type { BattleActionGroup } from '../../../battle/actions.ts'
import type { BattleState, PlayerIndex } from '../../../battle/types.ts'
import type { createPositionScorer } from '../../evaluate.ts'
import { shortlist, type PreviewBudget } from '../../search.ts'
import { distinctChoices } from '../../choiceCopies.ts'
import type { Strategy } from '../../strategy.ts'
import { followupRules } from './followups.ts'
import { sampleCandidates } from './sampleCandidates.ts'

interface Sampler {
  diverse: boolean
  share(layerBudget: number, width: number, index: number, spent: number): number
  select(state: BattleState, owner: PlayerIndex, groups: BattleActionGroup[], count: number, allowance: number): ReturnType<typeof shortlist>
}

const DEFAULT_SAMPLER: Sampler = {
  diverse: false,
  share: (layerBudget, width) => layerBudget / width,
  select: (state, owner, groups, count, allowance) =>
    shortlist(groups.map(group => distinctChoices(state, owner, group).group), allowance).slice(0, count),
}
const DIVERSE_SAMPLER: Sampler = {
  diverse: true,
  share: (layerBudget, width, index, spent) => (layerBudget - spent) / (width - index),
  select: sampleCandidates,
}

export interface BeamPolicy {
  createScorer?: typeof createPositionScorer
  followups: ReturnType<typeof followupRules>
  sampler: Sampler
  reply?: (state: BattleState, owner: PlayerIndex, budget: PreviewBudget, allowance: number,
    profile: Strategy, weights: EvaluationWeights) => number
  unlock?: (root: BattleState, owner: PlayerIndex) => (state: BattleState) => number
  preserveCandidateOrder?: boolean
  tauntReserve?: number
  tauntFinish?: boolean
}

export const BASIC_BEAM = { followups: followupRules(false), sampler: DEFAULT_SAMPLER } satisfies BeamPolicy
export const COMBINED_BEAM = { followups: followupRules(true), sampler: DIVERSE_SAMPLER } satisfies BeamPolicy
export const TAUNT_FINISH_BEAM = { ...COMBINED_BEAM, tauntFinish: true } satisfies BeamPolicy
