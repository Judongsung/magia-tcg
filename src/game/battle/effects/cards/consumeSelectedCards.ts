import { selectedTargets } from '../../resolution/multipleTargets.ts'
import type { EffectHandler } from '../types.ts'

export const consumeSelectedCards: EffectHandler = {
  apply(context) {
    const { state, owner, effect, choices, path } = context
    const hand = state.players[owner].hand
    const selected = new Set(selectedTargets(path, choices))
    let count = 0

    for (let index = hand.length - 1; index >= 0; index--) {
      const card = hand[index]

      if (!selected.has(card.instanceId) || !effect.cardIds!.includes(card.cardId)) continue
      hand.splice(index, 1)
      count++
    }
    context.result.consumedCount = count
  },
}
