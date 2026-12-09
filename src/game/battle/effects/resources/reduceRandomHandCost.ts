import { battleCards } from '../../cards/cardCatalog.ts'
import { EFFECT_TARGET } from '../../../../constants/cards/effects.ts'
import { resolvedIds } from '../targets.ts'
import { effectiveCardCost } from '../../cards/cardCost.ts'
import { randomIndex } from '../../random.ts'
import type { EffectHandler } from '../types.ts'

export const reduceRandomHandCost: EffectHandler = {
  apply(context) {
    const { state, owner, effect } = context
    const hand = state.players[owner].hand

    if (!hand.length) return

    const entry = effect.target === EFFECT_TARGET.CHOSEN_HAND_CARD
      ? hand.find(card => card.instanceId === resolvedIds(context)[0])
      : hand[randomIndex(state, hand.length)]

    if (!entry) return
    const minimum = effect.minimumCost ?? 0
    const reduction = Math.min(effect.amount ?? 1, effectiveCardCost(entry, battleCards(state).get(entry.cardId)!, state, owner) - minimum)

    if (reduction <= 0) return

    entry.costAdjustment = (entry.costAdjustment ?? 0) - reduction
    if (minimum) entry.minimumCost = Math.max(entry.minimumCost ?? 0, minimum)
  },
}
