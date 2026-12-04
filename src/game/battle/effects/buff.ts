import { applyStatBuff } from '../board/auras.ts'
import { unitTargets } from './targets.ts'
import type { EffectHandler } from './types.ts'

export const buff: EffectHandler = {
  refreshAuras: true,
  apply(context) {
    for (const unit of unitTargets(context)) {
      applyStatBuff(context.state, context.owner, unit, context.effect.attack ?? 0, context.effect.health ?? 0, context.effect.duration)
    }
  },
}
