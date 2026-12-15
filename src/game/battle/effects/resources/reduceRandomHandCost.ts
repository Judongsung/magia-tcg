import { battleCards } from '../../cards/cardCatalog.ts'
import { resolvedIds } from '../targets.ts'
import { effectiveCardCost } from '../../cards/cardCost.ts'
import { randomIndex } from '../../random.ts'
import type { EffectHandler } from '../types.ts'

export const reduceRandomHandCost: EffectHandler = {
  apply(context) {
    const { state, owner, effect } = context
    const hand = state.players[owner].hand

    if (!hand.length) return

    const targets = effect.target ? resolvedIds(context) : [hand[randomIndex(state, hand.length)].instanceId]
    const minimum = effect.minimumCost ?? 0

    for (const entry of hand) {
      if (!targets.includes(entry.instanceId)) continue
      const reduction = Math.min(effect.amount ?? 1, effectiveCardCost(entry, battleCards(state).get(entry.cardId)!, state, owner) - minimum)

      if (reduction <= 0) continue
      if (effect.untilLeavesHand) entry.handCostReduction = (entry.handCostReduction ?? 0) + reduction
      else {
        entry.costAdjustment = (entry.costAdjustment ?? 0) - reduction
        if (minimum) entry.minimumCost = Math.max(entry.minimumCost ?? 0, minimum)
      }
    }
  },
}
