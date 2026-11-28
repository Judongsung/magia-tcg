import { DECK_FIELD } from '../../constants/decks.ts'
import type { BattleDeck } from '../../game/decks/definition.ts'
import { isUserDeck } from '../../game/decks/userDeck.ts'
import type { GameText } from '../../locales/types.ts'

export function deckName(deck: BattleDeck, text: GameText) {
  if (DECK_FIELD.MODE in deck) return text.decks[deck.id]?.name ?? text.freeBattle.newDeckName.replace('{hero}', text.heroes[deck.heroId].name)

  return isUserDeck(deck) ? deck.userName : text.decks[deck.id].name
}
