import { TARGET_PREFIX } from '../../../constants/cards/effects.ts'
import { DAMAGE_KIND } from '../../../constants/battle/mechanics.ts'
import { targetStatus } from '../board/status.ts'
import { dealDamage } from '../combat/damage.ts'
import { matchesUnit } from '../resolution/conditions.ts'
import { resolvedIds } from './targets.ts'
import type { EffectHandler } from './types.ts'

export const damage: EffectHandler = {
  apply(context) {
    const { state, owner, source, effect } = context
    const filter = effect.amountPerFriendlyUnit
    const alternate = effect.amountIfTargetHasStatus
    const amount = filter
      ? state.players[owner].board.filter(unit => unit && unit.health > 0 && matchesUnit(unit, filter)).length
      : effect.amount!
    const spread = !effect.target?.startsWith(TARGET_PREFIX.ALL)

    for (const target of resolvedIds(context)) {
      const status = alternate && targetStatus(state, owner, target)?.store[alternate.status]
      const damage = alternate && status && status.stacks > 0 ? alternate.amount : amount

      dealDamage(state, owner, source.instanceId, target, damage, DAMAGE_KIND.EFFECT, spread)
    }
  },
}
