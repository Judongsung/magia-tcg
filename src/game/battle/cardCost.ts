import type { CardDefinition, CardEffect } from '../cards/definition.ts'
import type { BattleCard } from './types.ts'

export function effectiveCardCost(entry: BattleCard, card: CardDefinition) {
  const adjusted = card.cost + (entry.costAdjustment ?? 0)

  return Math.max(adjusted, entry.minimumCost ?? 0)
}

export function applyCardDiscount(entry: BattleCard, effect: CardEffect) {
  if (effect.costReduction) {
    entry.costAdjustment = (entry.costAdjustment ?? 0) - effect.costReduction
  }
  if (effect.minimumCost) {
    entry.minimumCost = Math.max(entry.minimumCost ?? 0, effect.minimumCost)
  }
}
