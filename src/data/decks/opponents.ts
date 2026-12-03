import { adventureOpponentFiles } from '#adventure-opponent-decks'
import { deckFiles } from '#deck-files'
import { opponentPresetFiles } from '#opponent-preset-files'
import type { OpponentRoles } from '../../game/decks/opponentRoles.ts'
import roles from './roles/opponents.json' with { type: 'json' }

export const opponentRoles: OpponentRoles = roles
export const adventureOpponentDecks = Object.values(adventureOpponentFiles)
export const opponentDecks = [
  ...adventureOpponentDecks,
  ...Object.values(opponentPresetFiles),
  ...Object.values(deckFiles).filter(deck => deck.systemOpponent),
]
