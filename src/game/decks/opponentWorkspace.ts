import type { OPPONENT_UPDATE } from '../../constants/development.ts'
import type { DeckDifficulty } from '../../constants/decks.ts'
import type { DeckCardEntry, OpponentDeckSource } from './definition.ts'
import type { OpponentRoles } from './opponentRoles.ts'

export interface OpponentWorkspace {
  revision: string
  decks: OpponentDeckSource[]
  deckNames: Record<string, string>
  roles: OpponentRoles
}

export type OpponentUpdate = { revision: string } & (
  | { type: typeof OPPONENT_UPDATE.CREATE; deckId: string; heroId: string; name: string; cards: DeckCardEntry[]; difficulty: DeckDifficulty }
  | { type: typeof OPPONENT_UPDATE.CARDS; deckId: string; name?: string; cards: DeckCardEntry[]; difficulty?: DeckDifficulty }
  | { type: typeof OPPONENT_UPDATE.ROLES; roles: OpponentRoles }
)
