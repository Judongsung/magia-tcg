import type { EffectHandler } from '../types.ts'

export const castSourceFromHand: EffectHandler = {
  apply({ state, owner, source }, playAutomaticSpell) {
    playAutomaticSpell(state, owner, source.instanceId)
  },
}
