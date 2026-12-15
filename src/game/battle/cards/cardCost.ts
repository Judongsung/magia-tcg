import { effectOwner } from '../players.ts'
import { activeCostModifiers } from '../hooks.ts'
import { COST_OPERATION } from '../../../constants/cards/effects.ts'
import type { CardDefinition, CardEffect, CostModifier } from '../../cards/definition.ts'
import { matchesCard, statValue } from '../resolution/conditions.ts'
import type { BattleCard, BattlePlayer, BattleState, PlayerIndex } from '../types.ts'

function costAmount(player: BattlePlayer, amount: CostModifier['amount']) {
  return typeof amount === 'number' ? amount : statValue(player, amount.stat) * amount.multiplier
}

export function effectiveCardCost(entry: BattleCard, card: CardDefinition, state?: BattleState, owner?: PlayerIndex) {
  let additiveCost = 0
  let override: { amount: number; priority: number } | undefined

  if (state && owner !== undefined) {
    if (card.selfCostModifier) additiveCost += costAmount(state.players[owner], card.selfCostModifier)

    for (const { owner: sourceOwner, modifier } of activeCostModifiers(state)) {
      if (effectOwner(sourceOwner, modifier.side) !== owner || !matchesCard(card, modifier.filter)) continue

      const amount = costAmount(state.players[sourceOwner], modifier.amount)

      if (modifier.operation === COST_OPERATION.ADD) additiveCost += amount
      if (modifier.operation === COST_OPERATION.SET && (modifier.priority ?? 0) >= (override?.priority ?? -Infinity)) {
        override = { amount, priority: modifier.priority ?? 0 }
      }
    }
  }

  const minimum = entry.minimumCost ?? 0
  const baseCost = override?.amount ?? card.cost
  const permanent = Math.max(minimum, baseCost + additiveCost + (entry.costAdjustment ?? 0) - (entry.handCostReduction ?? 0))
  const nextFloor = Math.min(permanent, entry.nextUseMinimumCost ?? 0)

  return Math.max(minimum, nextFloor, permanent - (entry.nextUseCostReduction ?? 0))
}

export function applyCardCostAdjustment(entry: BattleCard, effect: CardEffect) {
  const adjustment = (effect.costIncrease ?? 0) - (effect.costReduction ?? 0)

  if (adjustment) entry.costAdjustment = (entry.costAdjustment ?? 0) + adjustment
  if (effect.minimumCost) entry.minimumCost = Math.max(entry.minimumCost ?? 0, effect.minimumCost)
}
