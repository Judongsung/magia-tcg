import { EFFECT_TARGET } from '../../../constants/effects.ts'
import { hasOnlyFields } from './fields.ts'
import { unitTargets } from './targets.ts'
import type { EffectHandler } from './types.ts'

const TARGETS: readonly string[] = [
  EFFECT_TARGET.SELF, EFFECT_TARGET.CHOSEN_FRIENDLY_UNIT,
  EFFECT_TARGET.FRIENDLY_UNITS, EFFECT_TARGET.OTHER_FRIENDLY_UNITS,
]

export const buff: EffectHandler = {
  supports(effect) {
    const attack = effect.attack ?? 0
    const health = effect.health ?? 0

    return TARGETS.includes(effect.target ?? '')
      && Number.isInteger(attack) && attack >= 0
      && Number.isInteger(health) && health >= 0
      && (!effect.filter || (effect.target === EFFECT_TARGET.FRIENDLY_UNITS
        && typeof effect.filter.tag === 'string' && Object.keys(effect.filter).length === 1))
      && hasOnlyFields(effect, 'target', 'attack', 'health', 'targetKey', 'optionalTarget', 'filter')
  },
  apply(context) {
    const { effect } = context

    for (const unit of unitTargets(context)) {
      if (effect.filter?.tag && !unit.tags.includes(effect.filter.tag)) continue

      unit.attack += effect.attack ?? 0
      unit.health += effect.health ?? 0
      unit.maxHealth += effect.health ?? 0
    }
  },
}
