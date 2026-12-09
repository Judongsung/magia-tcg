import { CARD_TYPE_ORDER } from '../../../../constants/cards/definition.ts'
import type { CardDefinition } from '../../../../game/cards/definition.ts'
import type { GameText } from '../../../../locales/types.ts'
import { BASE_LOCALE } from '../../../../locales/index.ts'

export function cardOrder(names: GameText['cards'], language: string = BASE_LOCALE) {
  const byName = new Intl.Collator(language || BASE_LOCALE)

  return (a: CardDefinition, b: CardDefinition) => a.cost - b.cost ||
    CARD_TYPE_ORDER[a.type] - CARD_TYPE_ORDER[b.type] || byName.compare(names[a.id].name, names[b.id].name)
}
