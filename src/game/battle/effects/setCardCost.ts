import { COST_OPERATION } from '../../../constants/cards/effects.ts'
import type { EffectHandler } from './types.ts'

export const setCardCost: EffectHandler = {
  apply({ state, owner, effect }) {
    const { cardId, amount, side } = effect

    if (!cardId || amount === undefined || !Number.isSafeInteger(amount) || amount < 0) {
      throw new Error('A card cost override requires a card ID and a nonnegative cost')
    }

    state.costModifiers ??= []
    state.costModifiers.push({ owner, modifier: { operation: COST_OPERATION.SET, amount, side, filter: { cardId } } })
  },
}
