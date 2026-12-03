import { TARGET_PREFIX } from '../../../constants/cards/effects.ts'
import { dealAreaDamage, dealDamage } from '../combat/damage.ts'
import { targetStatus } from '../board/status.ts'
import { resolvedIds } from './targets.ts'
import type { EffectHandler } from './types.ts'

export const damageFromStatus: EffectHandler = {
  apply(context) {
    const { state, owner, source, effect } = context
    const apply = effect.target?.startsWith(TARGET_PREFIX.ALL) ? dealAreaDamage : dealDamage

    for (const id of resolvedIds(context)) {
      const stacks = targetStatus(state, owner, id)?.store[effect.status!]?.stacks ?? 0

      if (stacks <= 0) continue

      apply(state, owner, source.instanceId, id, stacks * (effect.multiplier ?? 1))
    }
  },
}
