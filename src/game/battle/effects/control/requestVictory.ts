import { RESOLUTION_STEP } from '../../../../constants/battle/events.ts'
import type { EffectHandler } from '../types.ts'

export const requestVictory: EffectHandler = {
  apply({ state, owner, source }) {
    state.events.unshift({ kind: RESOLUTION_STEP.VICTORY_REQUEST, owner, cardId: source.cardId })
  },
}
