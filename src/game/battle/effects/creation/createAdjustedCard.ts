import { battleCards } from '../../cards/cardCatalog.ts'
import { CREATED_CARD_SOURCE } from '../../../../constants/cards/effects.ts'
import { applyCardCostAdjustment } from '../../cards/cardCost.ts'
import type { BattleCard } from '../../types.ts'
import { addCreatedCards } from './createCard.ts'
import type { EffectContext, EffectHandler } from '../types.ts'

export function addAdjustedCards(context: EffectContext, pickCardId: () => string, costAdjustment?: number) {
  addCreatedCards(context, instanceId => {
    const entry: BattleCard = { cardId: pickCardId(), instanceId }

    if (costAdjustment !== undefined) entry.costAdjustment = costAdjustment
    applyCardCostAdjustment(entry, context.effect)

    return entry
  })
}

export const createAdjustedCard: EffectHandler = {
  apply(context) {
    const { state, source, effect } = context
    const copySource = effect.cardSource === CREATED_CARD_SOURCE.SELF
    const cardId = copySource ? source.cardId : effect.cardId

    if (!cardId || !battleCards(state).has(cardId)) throw new Error(`Unknown card for adjusted creation: '${cardId}'`)

    addAdjustedCards(context, () => cardId, copySource ? source.costAdjustment : undefined)
  },
}
