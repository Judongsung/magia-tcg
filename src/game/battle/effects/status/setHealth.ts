import { setUnitHealth } from '../../board/unitHealth.ts'
import { unitTargets } from '../targets.ts'
import type { EffectHandler } from '../types.ts'

export const setHealth: EffectHandler = {
  apply(context) {
    let healthLost = 0

    for (const unit of unitTargets(context)) {
      if (unit.health <= 0) continue

      const health = Math.min(unit.maxHealth, context.effect.amount!)

      healthLost += Math.max(0, unit.health - health)
      setUnitHealth(unit, health)
    }
    context.result.healthLost = healthLost
  },
}
