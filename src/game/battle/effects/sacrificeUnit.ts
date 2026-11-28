import { unitTargets } from './targets.ts'
import type { EffectHandler } from './types.ts'

export const sacrificeUnit: EffectHandler = {
  apply(context) {
    for (const unit of unitTargets(context)) {
      unit.health = 0
      delete unit.lastDamagedBy
    }
  },
}
