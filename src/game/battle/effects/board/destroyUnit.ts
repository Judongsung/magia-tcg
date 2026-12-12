import { EFFECT } from '../../../../constants/cards/effects.ts'
import { markUnitForDeath } from '../../combat/deaths.ts'
import { unitTargets } from '../targets.ts'
import type { EffectHandler } from '../types.ts'

export const destroyUnit: EffectHandler = {
  apply(context) {
    const { owner, source, effect, result } = context
    const cause = { owner, instanceId: source.instanceId, ...(effect.type === EFFECT.DESTROY_AND_EXILE && { exileOnDeath: true }) }

    result.destroyedUnits = []
    for (const unit of unitTargets(context)) markUnitForDeath(unit, cause)
  },
}
