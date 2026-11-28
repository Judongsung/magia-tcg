import { cardsById } from '../../../data/cards/index.ts'
import { effectiveCardCost } from '../cardCost.ts'
import { randomIndex } from '../random.ts'
import type { EffectHandler } from './types.ts'

export const reduceRandomHandCost: EffectHandler = {
  apply({ state, owner, effect }) {
    const hand = state.players[owner].hand

    if (!hand.length) return

    const entry = hand[randomIndex(state, hand.length)]
    const minimum = effect.minimumCost ?? 0
    const reduction = Math.min(effect.amount ?? 1, effectiveCardCost(entry, cardsById.get(entry.cardId)!, state, owner) - minimum)

    if (reduction <= 0) return

    entry.costAdjustment = (entry.costAdjustment ?? 0) - reduction
    if (minimum) entry.minimumCost = Math.max(entry.minimumCost ?? 0, minimum)
  },
}
