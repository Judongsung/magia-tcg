import { cardFiles } from '#card-files'
import type { CardDefinition } from '../../game/cards/definition.ts'

const officialById = new Map<string, (typeof cardFiles)[string]>()

for (const [path, card] of Object.entries(cardFiles)) {
  if (!card?.id || path !== `./${card.faction}/${card.id}.json`) {
    throw new Error(`Card ID and faction must match the file path: ${path}`)
  }
  if (officialById.has(card.id)) throw new Error(`Duplicate card ID "${card.id}" in ${path}`)
  officialById.set(card.id, card)
}

export const officialCards: readonly CardDefinition[] = [...officialById.keys()].sort().map(id => officialById.get(id)!)
export const officialCardsById: ReadonlyMap<string, CardDefinition> = officialById

const byId = new Map(officialById)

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
