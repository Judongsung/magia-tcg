import { deckFiles } from '#deck-files'
import type { DeckDefinition } from '../../game/decks/definition.ts'
import { DECK_DIFFICULTY } from '../../constants/decks.ts'
import { orderedCatalog } from '../orderedCatalog.ts'
import { adventureOpponentDecks, opponentRoles } from './opponents.ts'

const hellfireDeckIds = new Set(opponentRoles.hellfire)

export const decks: DeckDefinition[] = [
  ...orderedCatalog<DeckDefinition>(deckFiles).map(deck => deck.systemOpponent
    ? { ...deck, hellfireOpponent: hellfireDeckIds.has(deck.id) }
    : deck),
  ...adventureOpponentDecks.filter(deck => hellfireDeckIds.has(deck.id)).map(deck => ({
    ...deck, official: false, starterRecommended: false, aiOpponent: false, systemOpponent: true,
    difficulty: DECK_DIFFICULTY.HELLFIRE, hellfireOpponent: true,
  })),
]
