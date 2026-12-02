import { SEARCH_POLICY, type SearchPolicy } from '../../../constants/battle/ai.ts'
import { GAMEPLAY_STRATEGIES } from '../gameplay.ts'
import { createBeamStrategy } from './beam/index.ts'
import { BEAM_POLICIES } from './beam/policies.ts'
import { evaluatePosition } from '../evaluate.ts'
import { directAttackPressure } from '../directAttackPressure.ts'
import { chooseStandardAction } from './standard.ts'

const evaluateAttackThreat: typeof evaluatePosition = (state, owner, profile, weights) =>
  evaluatePosition(state, owner, profile, weights, directAttackPressure)

export const ACTION_STRATEGIES = {
  ...GAMEPLAY_STRATEGIES,
  [SEARCH_POLICY.STANDARD]: chooseStandardAction,
  [SEARCH_POLICY.ATTACK_THREAT]: (state, owner, weights, budget) => chooseStandardAction(state, owner, weights, budget, evaluateAttackThreat),
  [SEARCH_POLICY.BEAM]: createBeamStrategy(BEAM_POLICIES[SEARCH_POLICY.BEAM]),
  [SEARCH_POLICY.FOLLOWUPS]: createBeamStrategy(BEAM_POLICIES[SEARCH_POLICY.FOLLOWUPS]),
  [SEARCH_POLICY.SAMPLING]: createBeamStrategy(BEAM_POLICIES[SEARCH_POLICY.SAMPLING]),
  [SEARCH_POLICY.REPLY]: createBeamStrategy(BEAM_POLICIES[SEARCH_POLICY.REPLY]),
  [SEARCH_POLICY.UNLOCK]: createBeamStrategy(BEAM_POLICIES[SEARCH_POLICY.UNLOCK]),
  [SEARCH_POLICY.COMBINED]: createBeamStrategy(BEAM_POLICIES[SEARCH_POLICY.COMBINED]),
} satisfies Record<SearchPolicy, typeof chooseStandardAction>

export { chooseDefaultAction } from '../gameplay.ts'
