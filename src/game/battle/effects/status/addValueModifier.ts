import { effectSource } from '../../board/statModifiers.ts'
import { validValueModifier } from '../../../cards/valueModifier.ts'
import type { EffectHandler } from '../types.ts'

export const addValueModifier: EffectHandler = {
  refreshAuras: true,
  apply({ state, owner, effect, source, path }) {
    const modifier = effect.modifier

    if (!validValueModifier(modifier)) throw new Error('Invalid battle value modifier')

    state.valueModifiers ??= []
    state.valueModifiers.push({ owner, modifier: { ...modifier }, source: effectSource(owner, source, path) })
  },
}
