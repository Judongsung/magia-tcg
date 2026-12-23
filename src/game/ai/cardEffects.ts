import { BATTLE_VALUE } from '../../constants/battle/values.ts'
import { CARD_TYPES } from '../../constants/cards/definition.ts'
import { EFFECT, EFFECT_SIDE } from '../../constants/cards/effects.ts'
import type { CardDefinition, CardEffect } from '../cards/definition.ts'
import type { ValueModifier } from '../cards/valueModifier.ts'

export function hasEffect(effects: CardEffect[], matches: (effect: CardEffect) => boolean): boolean {
  return effects.some(effect => matches(effect)
    || (effect.effects && hasEffect(effect.effects, matches))
    || effect.branches?.some(branch => hasEffect(branch.effects, matches))
    || effect.options?.some(option => hasEffect(option.effects, matches)))
}

// Static compatibility only. A conditional branch may never run in the current position.
export function usesValue(card: Pick<CardDefinition, 'effects'> & Partial<Pick<CardDefinition, 'tags' | 'type'>>,
  modifier: ValueModifier, enemyApplier = false) {
  const matchesTag = !modifier.tag || !!card.tags?.includes(modifier.tag)

  if (modifier.value === BATTLE_VALUE.UNIT_ATTACK || modifier.value === BATTLE_VALUE.UNIT_HEALTH) {
    return matchesTag && card.type === CARD_TYPES.UNIT
  }

  return hasEffect(card.effects, effect => {
    if (modifier.value === BATTLE_VALUE.STATUS_STACKS) {
      return effect.type === EFFECT.APPLY_STATUS && (effect.applierSide === EFFECT_SIDE.ENEMY) === enemyApplier
        && (effect.status === modifier.status || effect.ifTargetHasStatus?.applyStatus === modifier.status)
    }
    if (modifier.value === BATTLE_VALUE.EFFECT_DAMAGE) {
      const multiplier = effect.resultRefs?.amount?.multiplier

      return matchesTag && (effect.type === EFFECT.DAMAGE || effect.type === EFFECT.DAMAGE_FROM_STATUS)
        || (typeof multiplier === 'object' && multiplier.value === modifier.value && multiplier.tag === modifier.tag)
    }
    if (modifier.value !== BATTLE_VALUE.BUFF_ATTACK && modifier.value !== BATTLE_VALUE.BUFF_HEALTH) return false
    const field = modifier.value === BATTLE_VALUE.BUFF_ATTACK ? effect.attack : effect.health

    return matchesTag && effect.type === EFFECT.BUFF && (field ?? 0) > 0
  })
}
