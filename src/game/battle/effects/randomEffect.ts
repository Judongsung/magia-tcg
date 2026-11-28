
import type { EffectHandler } from './types.ts'

export const randomEffect: EffectHandler = {
  apply({ state, owner, source, effect }) {
    state.actionSteps.unshift({ kind: 'roll', owner, source, effect, count: effect.amount ?? 1 })
  },
}
