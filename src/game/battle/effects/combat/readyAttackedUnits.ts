import { unitTargets } from '../targets.ts'
import type { EffectHandler } from '../types.ts'

export const readyAttackedUnits: EffectHandler = {
  apply(context) {
    for (const unit of unitTargets(context)) {
      if (!unit.attacked) continue

      unit.attacked = false
      unit.attackReady = true
    }
  },
}
