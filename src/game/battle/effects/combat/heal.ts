import { opponent } from '../../players.ts'
import { HERO_TARGET } from '../../../../constants/battle/rules.ts'
import { healHero } from '../../combat/damage.ts'
import { resolvedIds } from '../targets.ts'
import type { EffectHandler } from '../types.ts'

export const heal: EffectHandler = {
  apply(context) {
    for (const id of resolvedIds(context)) {
      const healed = healHero(context.state, id === HERO_TARGET ? opponent(context.owner) : context.owner, context.effect.amount!)
      context.result.healed = (context.result.healed ?? 0) + healed
    }
  },
}
