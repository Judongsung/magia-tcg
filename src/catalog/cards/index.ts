import { cardFiles } from '#card-files'
import { validStatCostModifier } from '../../game/cards/costModifier.ts'
import { assertDefinitionEffects } from '../../game/cards/validateEffect.ts'
import type { CardDefinition } from '../../game/cards/definition.ts'

const officialById = new Map<string, (typeof cardFiles)[string]>()

for (const [path, card] of Object.entries(cardFiles)) {
  if (!card?.id || path !== `./${card.faction}/${card.id}.json`) {
    throw new Error(`Card ID and faction must match the file path: ${path}`)
  }
  if (officialById.has(card.id)) throw new Error(`Duplicate card ID "${card.id}" in ${path}`)
  if (card.selfCostModifier !== undefined && !validStatCostModifier(card.selfCostModifier)) {
    throw new Error(`Invalid selfCostModifier in ${path}`)
  }
  assertDefinitionEffects(card.effects, card.id + '.effects', card.type)
  officialById.set(card.id, card)
}

export const officialCards: readonly CardDefinition[] = [...officialById.keys()].sort().map(id => officialById.get(id)!)
export const officialCardsById: ReadonlyMap<string, CardDefinition> = officialById
