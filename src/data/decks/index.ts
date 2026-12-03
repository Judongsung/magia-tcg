import { deckFiles } from '#deck-files'
import { opponentPresetFiles } from '#opponent-preset-files'
import type { DeckDefinition } from '../../game/decks/definition.ts'
import { DECK_DIFFICULTY } from '../../constants/decks.ts'
import { orderedCatalog } from '../orderedCatalog.ts'
import { adventureOpponentDecks, opponentRoles } from './opponents.ts'

const assignedOpponents = new Set(opponentRoles.freeBattle)

export const decks: DeckDefinition[] = [
  ...[...orderedCatalog<DeckDefinition>(deckFiles), ...orderedCatalog<DeckDefinition>(opponentPresetFiles)].map(deck => deck.systemOpponent
    ? { ...deck, aiOpponent: assignedOpponents.has(deck.id), hellfireOpponent: assignedOpponents.has(deck.id) && deck.difficulty === DECK_DIFFICULTY.HELLFIRE }
    : deck),
  ...adventureOpponentDecks.filter(deck => assignedOpponents.has(deck.id)).map(deck => ({
    ...deck, official: false, starterRecommended: false, aiOpponent: true, systemOpponent: true,
    difficulty: deck.difficulty ?? DECK_DIFFICULTY.NORMAL, hellfireOpponent: deck.difficulty === DECK_DIFFICULTY.HELLFIRE,
  })),
]
