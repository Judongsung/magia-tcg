import { CARD_TYPES } from '../../constants/cards.ts'
import type { CardDefinition } from '../../game/cards/definition.ts'
import type { GameText } from '../../locales/types.ts'
import { deckTagIds } from './cardTagNames.ts'

export function cardKeywords(card: CardDefinition, text: GameText, activeTags: readonly string[] = []) {
  const ids = new Set(text.cards[card.id].keywordIds)

  if (card.type === CARD_TYPES.PROJECT) ids.add(CARD_TYPES.PROJECT)

  for (const id of [...deckTagIds(card), ...activeTags]) {
    if (Object.hasOwn(text.keywords, id)) ids.add(id)
  }

  return [...ids].map(id => ({ id, ...text.keywords[id] }))
}
