import { drawCards } from '../setup.ts'
import { recordBattleEvent } from '../history.ts'
import { unitTargets } from './targets.ts'
import type { EffectHandler } from './types.ts'

export const repair: EffectHandler = {
  apply(context) {
    const { state, owner, effect } = context
    let totalRepaired = 0

    for (const unit of unitTargets(context)) {
      const restored = Math.min(effect.amount!, unit.maxHealth - unit.health)

      unit.health += restored
      totalRepaired += restored
    }

    state.players[owner].repairsPerformed += totalRepaired
    if (totalRepaired > 0) recordBattleEvent(state, owner, { kind: 'repair', amount: totalRepaired })
    if (totalRepaired > 0 && effect.drawOnSuccess) {
      drawCards(state, owner, effect.drawOnSuccess)
    }
  },
}
