import { TARGET_PREFIX } from '../../../constants/effects.ts'
import { DAMAGE_KIND } from '../../../constants/battleMechanics.ts'
import { dealDamage } from '../damage.ts'
import { targetStatus } from '../status.ts'
import { resolvedIds } from './targets.ts'
import type { EffectHandler } from './types.ts'

export const damageFromStatus: EffectHandler = {
  apply(context) {
    const { state, owner, source, effect } = context

    for (const id of resolvedIds(context)) {
      const stacks = targetStatus(state, owner, id)?.store[effect.status!]?.stacks ?? 0

      dealDamage(state, owner, source.instanceId, id, stacks * (effect.multiplier ?? 1), DAMAGE_KIND.EFFECT, !effect.target?.startsWith(TARGET_PREFIX.ALL))
    }
  },
}
