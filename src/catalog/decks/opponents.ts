import { adventureOpponentFiles } from '#adventure-opponent-decks'
import { hellfirePresetFiles, opponentPresetFiles } from '#opponent-preset-files'
import type { OpponentRoles } from '../../game/decks/opponentRoles.ts'
import roles from '../../data/decks/roles/opponents.json' with { type: 'json' }

export const opponentRoles: OpponentRoles = roles
export const adventureOpponentDecks = Object.values(adventureOpponentFiles)
export const opponentDecks = [
  ...adventureOpponentDecks,
  ...Object.values(opponentPresetFiles),
  ...Object.values(hellfirePresetFiles),
]
