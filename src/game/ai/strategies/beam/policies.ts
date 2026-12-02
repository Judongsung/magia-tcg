import { SEARCH_POLICY } from '../../../../constants/battle/ai.ts'
import type { BattleActionGroup } from '../../../battle/actions.ts'
import type { BattleState, PlayerIndex } from '../../../battle/types.ts'
import { shortlist } from '../../search.ts'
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
  select: (_state, _owner, groups, count, allowance) => shortlist(groups, allowance).slice(0, count),
}
const DIVERSE_SAMPLER: Sampler = {
  diverse: true,
  share: (layerBudget, width, index, spent) => (layerBudget - spent) / (width - index),
  select: sampleCandidates,
}
const EACH_INPUT = followupRules(false)
const GROUPED_INPUT = followupRules(true)

export interface BeamPolicy {
  followups: typeof GROUPED_INPUT
  sampler: Sampler
  reply?: boolean
  unlock?: boolean
  tauntFinish?: boolean
}

export const BEAM_POLICIES = {
  [SEARCH_POLICY.BEAM]: { followups: EACH_INPUT, sampler: DEFAULT_SAMPLER },
  [SEARCH_POLICY.FOLLOWUPS]: { followups: GROUPED_INPUT, sampler: DEFAULT_SAMPLER },
  [SEARCH_POLICY.SAMPLING]: { followups: EACH_INPUT, sampler: DIVERSE_SAMPLER },
  [SEARCH_POLICY.COMBINED]: { followups: GROUPED_INPUT, sampler: DIVERSE_SAMPLER },
  [SEARCH_POLICY.TAUNT_FINISH]: { followups: GROUPED_INPUT, sampler: DIVERSE_SAMPLER, tauntFinish: true },
  [SEARCH_POLICY.REPLY]: { followups: GROUPED_INPUT, sampler: DIVERSE_SAMPLER, reply: true },
  [SEARCH_POLICY.UNLOCK]: { followups: GROUPED_INPUT, sampler: DIVERSE_SAMPLER, unlock: true },
} satisfies Record<string, BeamPolicy>
