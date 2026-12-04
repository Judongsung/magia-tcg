import type { PLAYER_INDEX } from '../../constants/battle/rules.ts'
import type { DeckDifficulty } from '../../constants/decks.ts'
import type { OpeningCards, OwnedCard } from '../battle/types.ts'
import type { CostModifier } from '../cards/definition.ts'
import type { DeckCardEntry } from '../decks/definition.ts'

export type ChallengeSide = keyof typeof PLAYER_INDEX

export interface ChallengeDefinition {
  id: string
  opponentDeckId: string
  opponentDeckOverride?: {
    cards: DeckCardEntry[]
    openingHandSize: number
    difficulty?: DeckDifficulty
  }
  opponentHeroId: string
  startingSide?: ChallengeSide
  hiddenHealthOwner?: ChallengeSide
  afterMulligan?: OpeningCards<ChallengeSide>
  allowedVictorySources?: OwnedCard<ChallengeSide>[]
  costModifiers?: { owner: ChallengeSide; modifier: CostModifier }[]
}
