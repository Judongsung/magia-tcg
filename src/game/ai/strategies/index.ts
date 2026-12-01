import { SEARCH_POLICY, type SearchPolicy } from '../../../constants/battle/ai.ts'
import { chooseBeamAction } from './beam/index.ts'
import { BEAM_POLICIES, type BeamPolicy } from './beam/policies.ts'
import { chooseStandardAction } from './standard.ts'

function beam(policy: BeamPolicy): typeof chooseStandardAction {
  return (state, owner, weights, budget) => chooseBeamAction(state, owner, weights, budget, policy)
}

export const ACTION_STRATEGIES = {
  [SEARCH_POLICY.STANDARD]: chooseStandardAction,
  [SEARCH_POLICY.BEAM]: beam(BEAM_POLICIES[SEARCH_POLICY.BEAM]),
  [SEARCH_POLICY.FOLLOWUPS]: beam(BEAM_POLICIES[SEARCH_POLICY.FOLLOWUPS]),
  [SEARCH_POLICY.SAMPLING]: beam(BEAM_POLICIES[SEARCH_POLICY.SAMPLING]),
  [SEARCH_POLICY.COMBINED]: beam(BEAM_POLICIES[SEARCH_POLICY.COMBINED]),
} satisfies Record<SearchPolicy, typeof chooseStandardAction>
