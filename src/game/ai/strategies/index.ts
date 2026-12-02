import { DEFAULT_SEARCH_POLICY, SEARCH_POLICY, type SearchPolicy } from '../../../constants/battle/ai.ts'
import { chooseBeamAction } from './beam/index.ts'
import { BEAM_POLICIES, type BeamPolicy } from './beam/policies.ts'
import { evaluatePosition } from '../evaluate.ts'
import { directAttackPressure } from '../directAttackPressure.ts'
import { chooseStandardAction } from './standard.ts'

function beam(policy: BeamPolicy): typeof chooseStandardAction {
  return (state, owner, weights, budget) => chooseBeamAction(state, owner, weights, budget, policy)
}

const evaluateAttackThreat: typeof evaluatePosition = (state, owner, profile, weights) =>
  evaluatePosition(state, owner, profile, weights, directAttackPressure)

export const ACTION_STRATEGIES = {
  [SEARCH_POLICY.STANDARD]: chooseStandardAction,
  [SEARCH_POLICY.ATTACK_THREAT]: (state, owner, weights, budget) => chooseStandardAction(state, owner, weights, budget, evaluateAttackThreat),
  [SEARCH_POLICY.BEAM]: beam(BEAM_POLICIES[SEARCH_POLICY.BEAM]),
  [SEARCH_POLICY.FOLLOWUPS]: beam(BEAM_POLICIES[SEARCH_POLICY.FOLLOWUPS]),
  [SEARCH_POLICY.SAMPLING]: beam(BEAM_POLICIES[SEARCH_POLICY.SAMPLING]),
  [SEARCH_POLICY.REPLY]: beam(BEAM_POLICIES[SEARCH_POLICY.REPLY]),
  [SEARCH_POLICY.UNLOCK]: beam(BEAM_POLICIES[SEARCH_POLICY.UNLOCK]),
  [SEARCH_POLICY.COMBINED]: beam(BEAM_POLICIES[SEARCH_POLICY.COMBINED]),
  [SEARCH_POLICY.TAUNT_FINISH]: beam(BEAM_POLICIES[SEARCH_POLICY.TAUNT_FINISH]),
} satisfies Record<SearchPolicy, typeof chooseStandardAction>

export const chooseDefaultAction = ACTION_STRATEGIES[DEFAULT_SEARCH_POLICY]
