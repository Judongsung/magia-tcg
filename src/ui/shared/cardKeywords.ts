import type { CardDefinition } from '../../game/cards/definition.ts'
import type { GameText } from '../../locales/types.ts'

export function cardKeywords(card: CardDefinition, text: GameText, activeTags: readonly string[] = []) {
  const ids = new Set(text.cards[card.id].keywordIds)

  for (const id of [...card.tags, ...activeTags]) {
    if (Object.hasOwn(text.keywords, id)) ids.add(id)
  }

  return [...ids].map(id => ({ id, ...text.keywords[id] }))
}
