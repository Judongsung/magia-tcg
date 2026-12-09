import { RESOLUTION_STEP } from '../../../../constants/battle/events.ts'

import type { EffectHandler } from '../types.ts'

export const randomEffect: EffectHandler = {
  apply({ state, owner, source, effect, context }) {
    state.actionSteps.unshift({ kind: RESOLUTION_STEP.ROLL, owner, source, effect, count: effect.amount ?? 1, context })
  },
}
