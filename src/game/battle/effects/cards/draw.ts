import { drawCards } from '../../turn/drawCards.ts'
import type { EffectHandler } from '../types.ts'

export const draw: EffectHandler = {
  apply({ state, owner, effect, result, capture }) {
    drawCards(state, owner, effect.amount!, result, capture)
  },
}
