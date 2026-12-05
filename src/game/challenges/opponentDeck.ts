import { DECK_DIFFICULTY } from '../../constants/decks.ts'
import type { DeckDefinition, OpponentDeckSource } from '../decks/definition.ts'
import type { ChallengeDefinition } from './definition.ts'

type ChallengePreset = OpponentDeckSource & Pick<DeckDefinition, 'openingHandSize'>

export function resolveChallengeOpponentDeck<T extends ChallengePreset>(challenge: ChallengeDefinition, preset: T, faction: string) {
  const override = challenge.opponentDeckOverride

  return {
    ...preset, ...override, id: challenge.id, heroId: challenge.opponentHeroId, faction,
    difficulty: override?.difficulty ?? preset.difficulty ?? DECK_DIFFICULTY.NORMAL,
    strategyId: preset.strategyId ?? preset.id,
  }
}
