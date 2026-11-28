import { COMBAT_TAGS, HERO_TARGET } from '../../../constants/battle.ts'
import { EFFECT_TARGET } from '../../../constants/effects.ts'
import { opponent } from '../setup.ts'
import type { BattleUnit } from '../types.ts'
import { hasOnlyFields } from './fields.ts'
import { effectTargetKey, unitTargets } from './targets.ts'
import type { EffectHandler } from './types.ts'

const TARGETS: readonly string[] = [
  EFFECT_TARGET.FRIENDLY_HERO, EFFECT_TARGET.ENEMY_HERO, EFFECT_TARGET.ENEMY_UNITS,
  EFFECT_TARGET.CHOSEN_ENEMY, EFFECT_TARGET.CHOSEN_ENEMY_UNIT,
]

export function damageUnit(unit: BattleUnit, amount: number) {
  if (amount <= 0) return 0

  if (unit.tags.includes(COMBAT_TAGS.SHIELD)) {
    unit.tags = unit.tags.filter(tag => tag !== COMBAT_TAGS.SHIELD)

    return 0
  }

  const dealt = Math.min(amount, unit.health)

  unit.health -= dealt

  return dealt
}

export const damage: EffectHandler = {
  supports(effect) {
    return TARGETS.includes(effect.target ?? '') && Number.isInteger(effect.amount)
      && hasOnlyFields(effect, 'target', 'amount', 'targetKey', 'optionalTarget')
  },
  apply(context) {
    const { state, owner, effect, choices, path } = context
    const selected = choices[effectTargetKey(effect, path)]
    const friendlyHero = effect.target === EFFECT_TARGET.FRIENDLY_HERO

    if (friendlyHero || effect.target === EFFECT_TARGET.ENEMY_HERO || selected === HERO_TARGET) {
      const victim = state.players[friendlyHero ? owner : opponent(owner)]

      victim.health = Math.max(0, victim.health - effect.amount!)

      return
    }

    for (const unit of unitTargets(context)) {
      damageUnit(unit, effect.amount!)
    }
  },
}
