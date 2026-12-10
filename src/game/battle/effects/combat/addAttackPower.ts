import { RESOLUTION_STEP } from '../../../../constants/battle/events.ts'
import type { EffectHandler } from '../types.ts'

export const addAttackPower: EffectHandler = {
  apply({ state, owner, source, effect }) {
    const attack = state.actionSteps.find(step => step.kind === RESOLUTION_STEP.COMBAT_DAMAGE
      && step.owner === owner && step.attackerId === source.instanceId)

    if (attack?.kind === RESOLUTION_STEP.COMBAT_DAMAGE) attack.attackBonus += effect.amount!
  },
}
