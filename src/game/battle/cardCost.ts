import { cardsById } from '../../data/cards/index.ts'
import type { CardDefinition, CardEffect } from '../cards/definition.ts'
import { matchesCard } from './conditions.ts'
import { effectOwner } from './effects/targets.ts'
import type { BattleCard, BattleState, PlayerIndex } from './types.ts'

export function effectiveCardCost(entry: BattleCard, card: CardDefinition, state?: BattleState, owner?: PlayerIndex) {
  let cost = card.cost
  let override: { amount: number; priority: number } | undefined

  if (state && owner !== undefined) {
    for (const side of [0, 1] as const) {
      const player = state.players[side]
      const sources = [...player.board.flatMap(unit => unit ? [unit, ...(unit.equipment ?? [])] : []), player.project]

      for (const source of sources) {
        if (!source) continue

        for (const modifier of cardsById.get(source.cardId)?.costModifiers ?? []) {
          if (effectOwner(side, modifier.side) !== owner || !matchesCard(card, modifier.filter)) continue

          if (modifier.operation === 'add') cost += modifier.amount
          if (modifier.operation === 'set' && (modifier.priority ?? 0) >= (override?.priority ?? -Infinity)) {
            override = { amount: modifier.amount, priority: modifier.priority ?? 0 }
          }
        }
      }
    }
  }

  const minimum = entry.minimumCost ?? 0
  const permanent = Math.max(minimum, (override?.amount ?? cost) + (entry.costAdjustment ?? 0))
  const nextFloor = Math.min(permanent, entry.nextUseMinimumCost ?? 0)

  return Math.max(minimum, nextFloor, permanent - (entry.nextUseCostReduction ?? 0))
}

export function applyCardDiscount(entry: BattleCard, effect: CardEffect) {
  if (effect.costReduction) entry.costAdjustment = (entry.costAdjustment ?? 0) - effect.costReduction
  if (effect.minimumCost) entry.minimumCost = Math.max(entry.minimumCost ?? 0, effect.minimumCost)
}
