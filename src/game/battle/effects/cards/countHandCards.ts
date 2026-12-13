import { CONDITION } from '../../../../constants/cards/effects.ts'
import { conditionValue } from '../../resolution/conditions.ts'
import type { EffectHandler } from '../types.ts'

export const countHandCards: EffectHandler = {
  apply({ state, owner, effect, result }) {
    result.handCardCount = conditionValue(state, state.players[owner], {
      type: CONDITION.HAND_CARD, filter: { cardId: effect.cardId },
    })
  },
}
