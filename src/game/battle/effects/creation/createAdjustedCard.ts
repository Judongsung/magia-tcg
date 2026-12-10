import { battleCards } from '../../cards/cardCatalog.ts'
import { CREATED_CARD_SOURCE } from '../../../../constants/cards/effects.ts'
import { applyCardCostAdjustment } from '../../cards/cardCost.ts'
import type { BattleCard, BattleState, EffectResult, PlayerIndex } from '../../types.ts'
import type { CardEffect } from '../../../cards/definition.ts'
import { addCreatedCards } from './createCard.ts'
import type { EffectHandler } from '../types.ts'

export function addAdjustedCards(state: BattleState, owner: PlayerIndex, effect: CardEffect, cardId: string, costAdjustment?: number, result?: EffectResult) {
  addCreatedCards(state, owner, effect, instanceId => {
    const entry: BattleCard = { cardId, instanceId }

    if (costAdjustment !== undefined) entry.costAdjustment = costAdjustment
    applyCardCostAdjustment(entry, effect)

    return entry
  }, result)
}

export const createAdjustedCard: EffectHandler = {
  apply({ state, owner, source, effect, result }) {
    const copySource = effect.cardSource === CREATED_CARD_SOURCE.SELF
    const cardId = copySource ? source.cardId : effect.cardId

    if (!cardId || !battleCards(state).has(cardId)) throw new Error(`Unknown card for adjusted creation: '${cardId}'`)

    addAdjustedCards(state, owner, effect, cardId, copySource ? source.costAdjustment : undefined, result)
  },
}
