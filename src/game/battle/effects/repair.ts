import { EFFECT_TARGET } from '../../../constants/effects.ts'
import { drawCards } from '../setup.ts'
import { hasOnlyFields, optionalCount } from './fields.ts'
import { unitTargets } from './targets.ts'
import type { EffectHandler } from './types.ts'

const TARGETS: readonly string[] = [EFFECT_TARGET.CHOSEN_DAMAGED_FRIENDLY_UNIT, EFFECT_TARGET.DAMAGED_FRIENDLY_UNITS]

export const repair: EffectHandler = {
  supports(effect) {
    return TARGETS.includes(effect.target ?? '') && Number.isInteger(effect.amount) && effect.amount! > 0
      && optionalCount(effect.drawOnSuccess)
      && hasOnlyFields(effect, 'amount', 'target', 'targetKey', 'optionalTarget', 'drawOnSuccess')
  },
  apply(context) {
    const { state, owner, effect } = context
    let totalRepaired = 0

    for (const unit of unitTargets(context)) {
      const restored = Math.min(effect.amount!, unit.maxHealth - unit.health)

      unit.health += restored
      totalRepaired += restored
    }

    state.players[owner].repairsPerformed += totalRepaired
    if (totalRepaired > 0 && effect.drawOnSuccess) {
      drawCards(state, owner, effect.drawOnSuccess)
    }
  },
}
