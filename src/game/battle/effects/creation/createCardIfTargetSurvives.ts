import { addAdjustedCards } from './createAdjustedCard.ts'
import { unitTargets } from '../targets.ts'
import type { EffectHandler } from '../types.ts'

export const createCardIfTargetSurvives: EffectHandler = {
  apply(context) {
    const { state, owner, effect } = context

    if (unitTargets(context).some(unit => unit.health > 0)) addAdjustedCards(state, owner, effect, effect.cardId!)
  },
}
