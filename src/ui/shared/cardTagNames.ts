import { CARD_RULE_GROUPS, DECK_CARD_TAGS } from '../../constants/cards.ts'
import type { CardDefinition } from '../../game/cards/definition.ts'
import type { GameText } from '../../locales/types.ts'

export function cardTagNames(tags: string[], text: GameText) {
  return [...new Set(tags)]
    .map(id => text.cardFrame.tags[id] ?? text.keywords[id]?.name)
    .filter(Boolean)
}

export function deckTagIds(card: CardDefinition) {
  return Object.values(DECK_CARD_TAGS).filter(id => card.tags.includes(id))
}

export function cardGroupNames(card: CardDefinition, text: GameText) {
  const copy = text.cards[card.id]
  const groups = CARD_RULE_GROUPS.filter(id => card.tags.includes(id))

  return cardTagNames(groups, text).filter(name => !copy.name.includes(name) && !copy.text.includes(name))
}
