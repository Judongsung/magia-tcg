import { markUnitForDeath } from '../../combat/deaths.ts'
import { unitTargets } from '../targets.ts'
import type { EffectHandler } from '../types.ts'

export const destroyWeakerEnemy: EffectHandler = {
  apply(context) {
    const { owner, source } = context
    const cause = { owner, instanceId: source.instanceId }

    for (const enemy of unitTargets(context)) markUnitForDeath(enemy, cause)
  },
}
