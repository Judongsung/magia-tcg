import type { EffectHandler } from '../types.ts'

export const revealEnemyHand: EffectHandler = {
  apply({ state, owner }) {
    state.players[owner].opponentHandRevealed = true
  },
}
