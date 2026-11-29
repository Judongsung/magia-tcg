import { cardFiles } from '#card-files'

const byId = new Map<string, (typeof cardFiles)[string]>()

for (const [path, card] of Object.entries(cardFiles)) {
  if (!card?.id || path !== `./${card.faction}/${card.id}.json`) {
    throw new Error(`Card ID and faction must match the file path: ${path}`)
  }
  if (byId.has(card.id)) throw new Error(`Duplicate card ID "${card.id}" in ${path}`)
  byId.set(card.id, card)
}

export const cardsById: ReadonlyMap<string, (typeof cardFiles)[string]> = byId
export const cards = [...byId.keys()].sort().map(id => byId.get(id)!)

export function registerBattleTestCard(card: (typeof cards)[number]) {
  if (byId.has(card.id)) throw new Error('Battle test card ID already exists: ' + card.id)

  byId.set(card.id, card)

  return () => { byId.delete(card.id) }
}
