import { healHero } from '../damage.ts'
import { opponent } from '../setup.ts'
import { resolvedIds } from './targets.ts'
import type { EffectHandler } from './types.ts'

export const heal: EffectHandler = {
  apply(context) {
    for (const id of resolvedIds(context)) {
      healHero(context.state, id === 'hero' ? opponent(context.owner) : context.owner, context.effect.amount!)
    }
  },
}
