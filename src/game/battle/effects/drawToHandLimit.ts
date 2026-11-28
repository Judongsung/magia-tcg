import { BATTLE_RULES } from '../../../constants/battle.ts'
import { drawCards } from '../setup.ts'
import { hasOnlyFields } from './fields.ts'
import type { EffectHandler } from './types.ts'

export const drawToHandLimit: EffectHandler = {
  supports(effect) {
    return hasOnlyFields(effect)
  },
  apply({ state, owner }) {
    const missing = BATTLE_RULES.handLimit - state.players[owner].hand.length

    drawCards(state, owner, missing)
  },
}
