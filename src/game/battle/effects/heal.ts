import { opponent } from '../players.ts'
import { HERO_TARGET } from '../../../constants/battle.ts'
import { healHero } from '../damage.ts'
import { resolvedIds } from './targets.ts'
import type { EffectHandler } from './types.ts'

export const heal: EffectHandler = {
  apply(context) {
    for (const id of resolvedIds(context)) {
      healHero(context.state, id === HERO_TARGET ? opponent(context.owner) : context.owner, context.effect.amount!)
    }
  },
}
