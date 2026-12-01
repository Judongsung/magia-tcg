import { cardFiles } from '#card-files'
import type { CardDefinition } from '../../game/cards/definition.ts'

const byId = new Map<string, (typeof cardFiles)[string]>()

for (const [path, card] of Object.entries(cardFiles)) {
  if (!card?.id || path !== `./${card.faction}/${card.id}.json`) {
    throw new Error(`Card ID and faction must match the file path: ${path}`)
  }
  if (byId.has(card.id)) throw new Error(`Duplicate card ID "${card.id}" in ${path}`)
  byId.set(card.id, card)
}

export const officialCards: readonly CardDefinition[] = [...byId.keys()].sort().map(id => byId.get(id)!)

// Active battles also look up temporary workshop cards here.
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
