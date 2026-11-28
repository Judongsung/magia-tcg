import { drawCards } from '../setup.ts'
import { hasOnlyFields } from './fields.ts'
import type { EffectHandler } from './types.ts'

export const draw: EffectHandler = {
  onDeath: true,
  supports(effect) {
    return Number.isInteger(effect.amount) && hasOnlyFields(effect, 'amount')
  },
  apply({ state, owner, effect }) {
    drawCards(state, owner, effect.amount!)
  },
}
