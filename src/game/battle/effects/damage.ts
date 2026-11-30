import { TARGET_PREFIX } from '../../../constants/cards/effects.ts'
import { DAMAGE_KIND } from '../../../constants/battle/mechanics.ts'
import { dealDamage } from '../combat/damage.ts'
import { matchesUnit } from '../resolution/conditions.ts'
import { resolvedIds } from './targets.ts'
import type { EffectHandler } from './types.ts'

export const damage: EffectHandler = {
  apply(context) {
    const { state, owner, source, effect } = context
    const filter = effect.amountPerFriendlyUnit
    const amount = filter
      ? state.players[owner].board.filter(unit => unit && unit.health > 0 && matchesUnit(unit, filter)).length
      : effect.amount!
    const spread = !effect.target?.startsWith(TARGET_PREFIX.ALL)

    for (const target of resolvedIds(context)) dealDamage(state, owner, source.instanceId, target, amount, DAMAGE_KIND.EFFECT, spread)
  },
}
