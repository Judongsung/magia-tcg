import { validValueModifier, type ValueModifier } from '../../../game/cards/valueModifier.ts'
import { CARD_TYPES } from '../../../constants/cards/definition.ts'
import { isBoardEvent } from '../../../constants/battle/hooks.ts'
import { COMBAT_TAGS } from '../../../constants/battle/rules.ts'
import { validBoardPosition, validTargetLinks } from '../../../game/cards/validateEffect.ts'
import { AURA_ATTACK_SOURCE, AURA_TYPE, CARD_ZONE, EFFECT, EFFECT_SIDE } from '../../../constants/cards/effects.ts'
import type { CardDefinition, PositionBonus } from '../../../game/cards/definition.ts'
import { validConditions, type CardReferences, validDraftEffects } from './effectValidation.ts'
import { type DraftCondition, newRule, type DraftEffect } from './effectDraft.ts'

import { ABILITY_KIND, CONTINUOUS_EFFECT, CONTINUOUS_EFFECT_IDS, MIN_CONTINUOUS_AMOUNT, WORKSHOP_ABILITY_FIELD, WORKSHOP_AURA_TARGETS, type ContinuousEffect } from '../../../constants/workshop.ts'

export type AbilityKind = typeof ABILITY_KIND[keyof typeof ABILITY_KIND]

export type TriggeredAbility = DraftEffect & { kind: typeof ABILITY_KIND.TRIGGERED }
interface ContinuousValueAbility {
  id: string
  kind: typeof ABILITY_KIND.CONTINUOUS
  effect: typeof CONTINUOUS_EFFECT.VALUE_MODIFIER
  modifier: ValueModifier
  template?: string
}

type ContinuousAbility = ContinuousCostAbility | ContinuousValueAbility

interface ContinuousCostAbility {
  kind: typeof ABILITY_KIND.CONTINUOUS
  id: string
  side: typeof EFFECT_SIDE[keyof typeof EFFECT_SIDE]
  type: CardDefinition['type']
  effect: Exclude<ContinuousEffect, typeof CONTINUOUS_EFFECT.VALUE_MODIFIER>
  amount: number
  template?: string
}
export interface ReplacementAbility {
  kind: typeof ABILITY_KIND.REPLACEMENT
  id: string
  destination: typeof CARD_ZONE.EXILE
  template?: string
}
export type SubscriptionAbility = DraftEffect & { kind: typeof ABILITY_KIND.CONTINUOUS }
export interface AuraAbility {
  kind: typeof ABILITY_KIND.AURA
  id: string
  auraType?: string
  tag?: string
  attack?: number
  health?: number
  reduction?: number
  filterTag?: string
  connected?: boolean
  attackFrom?: typeof AURA_ATTACK_SOURCE
  attackScale?: number
  healthScale?: number
  sourceInFormation?: boolean
  includeImmune?: boolean
  target?: string
  conditions: DraftCondition[]
  template?: string
}

interface PositionAbility {
  kind: typeof ABILITY_KIND.POSITION
  id: string
  bonus: PositionBonus & { slot: number }
  template?: string
}

export type DraftAbility = PositionAbility | AuraAbility | TriggeredAbility | SubscriptionAbility | ContinuousAbility | ReplacementAbility

export function hasEffectRule(row: DraftAbility): row is TriggeredAbility | SubscriptionAbility {
  return WORKSHOP_ABILITY_FIELD.RULE in row
}

export function hasContinuousEffect(row: DraftAbility): row is ContinuousAbility {
  return row.kind === ABILITY_KIND.CONTINUOUS && WORKSHOP_ABILITY_FIELD.EFFECT in row
}

export const createAbility = {
  [ABILITY_KIND.POSITION]: (id: string): PositionAbility => ({ id, kind: ABILITY_KIND.POSITION, bonus: { slot: 1, attack: 1 } }),
  [ABILITY_KIND.AURA]: (id: string): AuraAbility => ({ id, kind: ABILITY_KIND.AURA, tag: COMBAT_TAGS.STEALTH, conditions: [] }),
  [ABILITY_KIND.TRIGGERED]: (id: string): TriggeredAbility => ({ id, kind: ABILITY_KIND.TRIGGERED, rule: newRule(EFFECT.DAMAGE) }),
  [ABILITY_KIND.CONTINUOUS]: (id: string): ContinuousCostAbility => ({
    id, kind: ABILITY_KIND.CONTINUOUS, side: EFFECT_SIDE.FRIENDLY, type: CARD_TYPES.SPELL,
    effect: CONTINUOUS_EFFECT.COST_DECREASE, amount: 1,
  }),
  [ABILITY_KIND.REPLACEMENT]: (id: string): ReplacementAbility => ({ id, kind: ABILITY_KIND.REPLACEMENT, destination: CARD_ZONE.EXILE }),
}

export function validAbilities(value: unknown, cardType: CardDefinition['type'], references?: CardReferences, heroPower = false): value is DraftAbility[] {
  if (!Array.isArray(value)) return false

  const ids = new Set<string>()
  let hasReplacement = false

  return value.every(row => {
    if (!row || typeof row.id !== 'string' || !row.id || ids.has(row.id)) return false
    if (row.template !== undefined && typeof row.template !== 'string') return false
    ids.add(row.id)

    if (row.kind === ABILITY_KIND.POSITION) {
      const bonus = row.bonus

      return !!bonus && validBoardPosition(bonus.slot)
        && [bonus.attack, bonus.adjacentReduction].every(value => value === undefined || Number.isSafeInteger(value) && value >= 0)
        && [bonus.tag, bonus.afterAttackTag].every(tag => tag === undefined || Object.values(COMBAT_TAGS).includes(tag))
        && Boolean(bonus.attack || bonus.tag || bonus.adjacentReduction || bonus.afterAttackTag)
    }
    if (row.kind === ABILITY_KIND.AURA) {
      const type = row.auraType ?? AURA_TYPE.GRANT_TAG
      const validEffect = type === AURA_TYPE.STAT ? [row.attack, row.health].every(n => n === undefined || Number.isSafeInteger(n))
        : type === AURA_TYPE.STAT_FROM_SOLE_ENEMY_ATTACK ? [row.attackScale, row.healthScale].every(n => n === undefined || Number.isSafeInteger(n))
        : type === AURA_TYPE.SET_ATTACK_FROM_SOURCE ? true
        : type === AURA_TYPE.DAMAGE_REDUCTION ? Number.isSafeInteger(row.reduction) && row.reduction >= 0
        : type === AURA_TYPE.GRANT_TAG && Object.values(COMBAT_TAGS).includes(row.tag)

      return validEffect && (row.filterTag === undefined || typeof row.filterTag === 'string')
      && (row.connected === undefined || typeof row.connected === 'boolean')
      && (row.attackFrom === undefined || type === AURA_TYPE.STAT && row.attackFrom === AURA_ATTACK_SOURCE)
      && (row.includeImmune === undefined || typeof row.includeImmune === 'boolean')
      && (row.sourceInFormation === undefined || typeof row.sourceInFormation === 'boolean')
      && (row.target === undefined || WORKSHOP_AURA_TARGETS.includes(row.target))
      && Array.isArray(row.conditions) && validConditions(row.conditions, references)
    }
    if (row.kind === ABILITY_KIND.TRIGGERED) return validDraftEffects([row], cardType, references)
    if (row.kind === ABILITY_KIND.CONTINUOUS) {
      if (WORKSHOP_ABILITY_FIELD.RULE in row) return !!row.rule && isBoardEvent(row.rule.trigger) && validDraftEffects([row], CARD_TYPES.UNIT, references)

      if (row.effect === CONTINUOUS_EFFECT.VALUE_MODIFIER) return validValueModifier(row.modifier)

      return Object.values(EFFECT_SIDE).includes(row.side) && Object.values(CARD_TYPES).includes(row.type)
        && CONTINUOUS_EFFECT_IDS.includes(row.effect) && Number.isSafeInteger(row.amount) && row.amount >= MIN_CONTINUOUS_AMOUNT
    }
    if (row.kind !== ABILITY_KIND.REPLACEMENT || row.destination !== CARD_ZONE.EXILE || hasReplacement) return false

    hasReplacement = true

    return true
  }) && (heroPower ? [ABILITY_KIND.TRIGGERED, ABILITY_KIND.CONTINUOUS] : [undefined])
    .every(kind => validTargetLinks(effectRows(value, kind).map(row => row.rule)))
}

export function effectRows(rows: DraftAbility[], kind?: AbilityKind) {
  return rows.filter(hasEffectRule).filter(row => !kind || row.kind === kind)
}
