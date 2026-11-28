import { createCard } from './createCard.ts'
import { unitTargets } from './targets.ts'
import type { EffectHandler } from './types.ts'

export const createCardIfTargetSurvives: EffectHandler = {
  apply(context) {
    if (unitTargets(context).some(unit => unit.health > 0)) createCard.apply(context)
  },
}
