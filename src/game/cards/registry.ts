import { officialCardsById } from '../../catalog/cards/index.ts'
import type { CardDefinition } from './definition.ts'

const byId = new Map(officialCardsById)

// Includes temporarily registered cards used by test fixtures.
export const cardsById: ReadonlyMap<string, CardDefinition> = byId

export function registerBattleCards(definitions: readonly CardDefinition[]) {
  const added = new Map<string, CardDefinition>()

  for (const card of definitions) {
    if (byId.has(card.id) || added.has(card.id)) throw new Error(`Battle card ID already exists: ${card.id}`)

    added.set(card.id, card)
  }
  for (const [id, card] of added) byId.set(id, card)

  return () => {
    for (const [id, card] of added) {
      if (byId.get(id) === card) byId.delete(id)
    }
  }
}

export function registerBattleTestCard(card: CardDefinition) {
  return registerBattleCards([card])
}
