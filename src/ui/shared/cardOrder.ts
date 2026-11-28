import type { CardDefinition } from '../../game/cards/definition.ts'
import type { GameText } from '../../locales/types.ts'
import { BASE_LOCALE } from '../../locales/index.ts'

const typeOrder: Record<CardDefinition['type'], number> = { project: 0, spell: 1, equipment: 2, unit: 3 }

export function cardOrder(names: GameText['cards'], language: string = BASE_LOCALE) {
  const byName = new Intl.Collator(language || BASE_LOCALE)
  return (a: CardDefinition, b: CardDefinition) => a.cost - b.cost ||
    typeOrder[a.type] - typeOrder[b.type] || byName.compare(names[a.id].name, names[b.id].name)
}
