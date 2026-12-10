import { BATTLE_RULES } from '../../../../constants/battle/rules.ts'
import { drawCards } from '../../turn/drawCards.ts'
import type { EffectHandler } from '../types.ts'

export const drawToHandLimit: EffectHandler = {
  apply({ state, owner, result, capture }) {
    const missing = BATTLE_RULES.HAND_LIMIT - state.players[owner].hand.length

    drawCards(state, owner, missing, result, capture)
  },
}
