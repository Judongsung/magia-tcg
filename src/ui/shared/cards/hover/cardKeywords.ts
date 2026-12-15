import { DISCARD_AT_TURN_END_KEYWORD } from '../../../../constants/keywordMarks.ts'
import { CARD_TAG, CARD_TYPES } from '../../../../constants/cards/definition.ts'
import { COMBAT_TAGS } from '../../../../constants/battle/rules.ts'
import type { CardDefinition } from '../../../../game/cards/definition.ts'
import type { GameText } from '../../../../locales/types.ts'
import { deckTagIds } from '../cardTagNames.ts'

const INTRINSIC_KEYWORDS = [CARD_TAG.UNIDENTIFIED, CARD_TAG.IRON_MOUNTAIN,
  COMBAT_TAGS.INSCRUTABLE, COMBAT_TAGS.OVERWHELM, COMBAT_TAGS.CLEAVE]

export function cardKeywords(card: CardDefinition, text: GameText, activeTags: readonly string[] = [], discardAtTurnEnd = false) {
  const ids = new Set<string>()

  if (discardAtTurnEnd) ids.add(DISCARD_AT_TURN_END_KEYWORD)
  for (const id of text.cards[card.id].keywordIds ?? []) ids.add(id)

  if (card.type === CARD_TYPES.PROJECT) ids.add(CARD_TYPES.PROJECT)

  for (const id of INTRINSIC_KEYWORDS) {
    if (card.tags.includes(id)) ids.add(id)
  }

  for (const id of [...deckTagIds(card), ...activeTags]) {
    if (Object.hasOwn(text.keywords, id)) ids.add(id)
  }

  return [...ids].map(id => ({ id, ...text.keywords[id] }))
}
