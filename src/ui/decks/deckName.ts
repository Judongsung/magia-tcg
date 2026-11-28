import type { DeckDefinition } from '../../game/decks/definition.ts'
import { isUserDeck } from '../../game/decks/userDeck.ts'
import type { GameText } from '../../locales/types.ts'

export function deckName(deck: DeckDefinition, text: GameText) {
  return isUserDeck(deck) ? deck.userName : text.decks[deck.id].name
}
