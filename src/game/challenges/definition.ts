import type { PLAYER_INDEX } from '../../constants/battle/rules.ts'
import type { OpeningCards, OwnedCard } from '../battle/types.ts'
import type { CostModifier } from '../cards/definition.ts'

export type ChallengeSide = keyof typeof PLAYER_INDEX

export interface ChallengeDefinition {
  id: string
  opponentDeckId: string
  opponentHeroId: string
  hiddenHealthOwner?: ChallengeSide
  afterMulligan?: OpeningCards<ChallengeSide>
  allowedVictorySources?: OwnedCard<ChallengeSide>[]
  costModifiers?: { owner: ChallengeSide; modifier: CostModifier }[]
}
