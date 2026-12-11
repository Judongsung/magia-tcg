import { cardsById } from '../../cards/registry.ts'
import { officialCardsById } from '../../../catalog/cards/index.ts'
import type { CardDefinition } from '../../cards/definition.ts'
import type { BattleState } from '../types.ts'

const catalogs = new WeakMap<readonly CardDefinition[], ReadonlyMap<string, CardDefinition>>()

export function battleCards({ customCards }: Pick<BattleState, 'customCards'>): ReadonlyMap<string, CardDefinition> {
  if (!customCards?.length) return officialCardsById

  const existing = catalogs.get(customCards)

  if (existing) return existing

  const catalog = new Map(officialCardsById)

  for (const card of customCards) {
    if (catalog.has(card.id)) throw new Error(`Battle card ID already exists: ${card.id}`)
    catalog.set(card.id, card)
  }
  catalogs.set(customCards, catalog)

  return catalog
}

// Legacy test registrations are read once when creating a battle.
export function registeredTestCards() {
  if (cardsById.size === officialCardsById.size) return []

  return [...cardsById.values()].filter(card => !officialCardsById.has(card.id))
}
