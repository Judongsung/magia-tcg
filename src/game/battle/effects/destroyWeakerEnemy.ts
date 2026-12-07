import { markUnitForDeath } from '../combat/deaths.ts'
import { unitTargets } from './targets.ts'
import type { EffectHandler } from './types.ts'

export const destroyWeakerEnemy: EffectHandler = {
  apply(context) {
    const { owner, source } = context
    const [enemy] = unitTargets(context)

    if (enemy) markUnitForDeath(enemy, { owner, instanceId: source.instanceId })
  },
}
