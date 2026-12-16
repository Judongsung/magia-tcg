import { DECK_DIFFICULTY } from '../../src/constants/decks.ts'
import type { DeckDefinition } from '../../src/game/decks/definition.ts'

// Record the effective difficulty in the experiment's deck snapshot so replays
// use the same budget without changing the catalog or its NPC seating rules.
export function teacherDeck(deck: DeckDefinition): DeckDefinition {
  return { ...deck, difficulty: DECK_DIFFICULTY.HELLFIRE }
}
