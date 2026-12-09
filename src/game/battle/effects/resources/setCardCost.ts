import { COST_OPERATION } from '../../../../constants/cards/effects.ts'
import type { EffectHandler } from '../types.ts'

export const setCardCost: EffectHandler = {
  apply({ state, owner, effect }) {
    const { cardId, side, amount, operation = COST_OPERATION.SET } = effect

    if (!cardId || amount === undefined || !Number.isSafeInteger(amount)
      || (operation !== COST_OPERATION.ADD && (operation !== COST_OPERATION.SET || amount < 0))) {
      throw new Error('A card cost change requires a card ID, a valid operation, and a valid amount')
    }

    state.costModifiers ??= []
    state.costModifiers.push({ owner, modifier: { operation, amount, side, filter: { cardId } } })
  },
}
