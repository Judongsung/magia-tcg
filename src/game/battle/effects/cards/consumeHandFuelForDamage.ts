import { damage } from '../combat/damage.ts'
import type { EffectHandler } from '../types.ts'

export const consumeHandFuelForDamage: EffectHandler = {
  apply(context) {
    const { state, owner, effect, choices, path } = context
    const hand = state.players[owner].hand
    let count = 0

    for (const cardId of effect.cardIds!) {
      let remaining = Number(choices[path + '/' + cardId] ?? 0)

      for (let i = 0; remaining > 0 && i < hand.length;) {
        if (hand[i].cardId !== cardId) { i++; continue }

        hand.splice(i, 1)
        count++
        remaining--
      }
    }
    damage.apply({ ...context, effect: { ...effect, amount: effect.baseAmount! + count * effect.perCard! } })
  },
}
