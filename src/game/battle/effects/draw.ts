import { drawCards } from '../setup.ts'
import type { EffectHandler } from './types.ts'

export const draw: EffectHandler = {
  apply({ state, owner, effect }) {
    drawCards(state, owner, effect.amount!)
  },
}
