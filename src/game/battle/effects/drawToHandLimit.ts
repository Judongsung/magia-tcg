import { BATTLE_RULES } from '../../../constants/battle.ts'
import { drawCards } from '../setup.ts'
import type { EffectHandler } from './types.ts'

export const drawToHandLimit: EffectHandler = {
  apply({ state, owner }) {
    const missing = BATTLE_RULES.HAND_LIMIT - state.players[owner].hand.length

    drawCards(state, owner, missing)
  },
}
