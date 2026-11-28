import { hasOnlyFields } from './fields.ts'
import type { EffectHandler } from './types.ts'

export const revealEnemyHand: EffectHandler = {
  supports(effect) {
    return hasOnlyFields(effect)
  },
  apply({ state, owner }) {
    state.players[owner].opponentHandRevealed = true
  },
}
