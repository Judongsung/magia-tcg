import { dealDamage } from '../damage.ts'
import { resolvedIds } from './targets.ts'
import type { EffectHandler } from './types.ts'

export const damage: EffectHandler = {
  apply(context) {
    const { state, owner, source, effect } = context
    const spread = !effect.target?.startsWith('all')

    for (const target of resolvedIds(context)) dealDamage(state, owner, source.instanceId, target, effect.amount!, 'effect', spread)
  },
}
