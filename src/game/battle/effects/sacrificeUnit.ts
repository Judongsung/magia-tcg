import { canLeaveBoardByEffect } from '../board/board.ts'
import { unitTargets } from './targets.ts'
import type { EffectHandler } from './types.ts'

export const sacrificeUnit: EffectHandler = {
  apply(context) {
    for (const unit of unitTargets(context)) {
      if (!canLeaveBoardByEffect(unit)) continue

      unit.health = 0
      delete unit.lastDamagedBy
    }
  },
}
