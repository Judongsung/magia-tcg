import { grantTag as grantUnitTag } from '../../board/auras.ts'
import { unitTargets } from '../targets.ts'
import type { EffectHandler } from '../types.ts'

export const grantTag: EffectHandler = {
  refreshAuras: true,
  apply(context) {
    for (const unit of unitTargets(context)) {
      if (!context.effect.onlyIfEquipped || unit.equipment?.length) grantUnitTag(unit, context.effect.tag!)
    }
  },
}
