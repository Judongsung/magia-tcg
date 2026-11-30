import { buffUnit } from '../board/auras.ts'
import { unitTargets } from './targets.ts'
import type { EffectHandler } from './types.ts'

export const buff: EffectHandler = {
  refreshAuras: true,
  apply(context) {
    for (const unit of unitTargets(context)) {
      buffUnit(unit, context.effect.attack ?? 0, context.effect.health ?? 0)
    }
  },
}
