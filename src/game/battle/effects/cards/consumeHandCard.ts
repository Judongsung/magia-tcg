
import type { EffectHandler } from '../types.ts'

export const consumeHandCard: EffectHandler = {
  apply({ state, owner, effect, result }) {
    const hand = state.players[owner].hand
    let remaining = effect.amount ?? 1

    state.players[owner].hand = hand.filter(entry => {
      if (remaining <= 0 || entry.cardId !== effect.cardId) return true

      remaining--

      return false
    })
    result.consumedCount = (effect.amount ?? 1) - remaining
  },
}
