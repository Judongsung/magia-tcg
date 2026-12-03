import { effectOwner } from './players.ts'
import { costSources, sourceCostModifiers } from './hooks.ts'
import { COST_OPERATION } from '../../constants/cards/effects.ts'
import type { CardDefinition, CardEffect } from '../cards/definition.ts'
import { matchesCard } from './resolution/conditions.ts'
import { isVictorySpell } from './spellObjective.ts'
import type { BattleCard, BattleState, PlayerIndex } from './types.ts'

export function effectiveCardCost(entry: BattleCard, card: CardDefinition, state?: BattleState, owner?: PlayerIndex) {
  if (state?.spellObjective && isVictorySpell(state, owner, card.id)) return Math.max(0, card.cost - state.spellObjective.damage)

  let cost = card.cost
  let override: { amount: number; priority: number } | undefined

  if (state && owner !== undefined) {
    for (const registration of costSources(state)) {
      for (const modifier of sourceCostModifiers(registration) ?? []) {
        if (effectOwner(registration.owner, modifier.side) !== owner || !matchesCard(card, modifier.filter)) continue

        if (modifier.operation === COST_OPERATION.ADD) cost += modifier.amount
        if (modifier.operation === COST_OPERATION.SET && (modifier.priority ?? 0) >= (override?.priority ?? -Infinity)) {
          override = { amount: modifier.amount, priority: modifier.priority ?? 0 }
        }
      }
    }
  }

  const minimum = entry.minimumCost ?? 0
  const permanent = Math.max(minimum, (override?.amount ?? cost) + (entry.costAdjustment ?? 0))
  const nextFloor = Math.min(permanent, entry.nextUseMinimumCost ?? 0)

  return Math.max(minimum, nextFloor, permanent - (entry.nextUseCostReduction ?? 0))
}

export function applyCardCostAdjustment(entry: BattleCard, effect: CardEffect) {
  const adjustment = (effect.costIncrease ?? 0) - (effect.costReduction ?? 0)

  if (adjustment) entry.costAdjustment = (entry.costAdjustment ?? 0) + adjustment
  if (effect.minimumCost) entry.minimumCost = Math.max(entry.minimumCost ?? 0, effect.minimumCost)
}
