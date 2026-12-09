import { dealCardDamage } from '../../combat/damage.ts'
import { targetStatus } from '../../board/status.ts'
import { resolvedIds } from '../targets.ts'
import type { EffectHandler } from '../types.ts'

export const damageFromStatus: EffectHandler = {
  apply(context) {
    const { state, owner, effect } = context

    for (const id of resolvedIds(context)) {
      const stacks = targetStatus(state, owner, id)?.store[effect.status!]?.stacks ?? 0

      if (stacks <= 0) continue

      dealCardDamage(context, id, stacks * (effect.multiplier ?? 1))
    }
  },
}
