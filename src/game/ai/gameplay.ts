import { DEFAULT_SEARCH_POLICY, GAMEPLAY_SEARCH_POLICY } from '../../constants/battle/ai.ts'
import { TAUNT_FINISH_BEAM } from './strategies/beam/config.ts'
import { createBeamStrategy } from './strategies/beam/index.ts'

export const GAMEPLAY_STRATEGIES = {
  [GAMEPLAY_SEARCH_POLICY.TAUNT_FINISH]: createBeamStrategy(TAUNT_FINISH_BEAM),
}

export const chooseDefaultAction = GAMEPLAY_STRATEGIES[DEFAULT_SEARCH_POLICY]
