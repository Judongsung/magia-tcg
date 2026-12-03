import { AI_SETTINGS, DEFAULT_SEARCH_POLICY, DIFFICULTY_PREVIEWS, GAMEPLAY_SEARCH_POLICY } from '../../constants/battle/ai.ts'
import type { DeckDifficulty } from '../../constants/decks.ts'
import type { PreviewBudget } from './search.ts'
import { TAUNT_FINISH_BEAM } from './strategies/beam/config.ts'
import { createBeamStrategy } from './strategies/beam/index.ts'

export const GAMEPLAY_STRATEGIES = {
  [GAMEPLAY_SEARCH_POLICY.TAUNT_FINISH]: createBeamStrategy(TAUNT_FINISH_BEAM),
}

export const chooseDefaultAction = GAMEPLAY_STRATEGIES[DEFAULT_SEARCH_POLICY]

export function decisionBudget(difficulty?: DeckDifficulty): PreviewBudget {
  return { used: 0, limit: difficulty ? DIFFICULTY_PREVIEWS[difficulty] : AI_SETTINGS.MAX_PREVIEWS }
}
