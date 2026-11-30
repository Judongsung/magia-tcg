import { CARD_TYPES } from '../../../constants/cards/definition.ts'
import { isBoardEvent } from '../../../constants/battle/hooks.ts'
import { CARD_ZONE, EFFECT, EFFECT_SIDE } from '../../../constants/cards/effects.ts'
import type { CardDefinition } from '../../../game/cards/definition.ts'
import { newRule, validDraftEffects, type DraftEffect } from './effectRules.ts'

import { ABILITY_KIND, CONTINUOUS_EFFECT, CONTINUOUS_EFFECT_IDS, MIN_CONTINUOUS_AMOUNT, WORKSHOP_ABILITY_FIELD, type ContinuousEffect } from '../../../constants/workshop.ts'

export type AbilityKind = typeof ABILITY_KIND[keyof typeof ABILITY_KIND]

export type TriggeredAbility = DraftEffect & { kind: typeof ABILITY_KIND.TRIGGERED }
export interface ContinuousAbility {
  kind: typeof ABILITY_KIND.CONTINUOUS
  id: string
  side: typeof EFFECT_SIDE[keyof typeof EFFECT_SIDE]
  type: CardDefinition['type']
  effect: ContinuousEffect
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
export type DraftAbility = TriggeredAbility | SubscriptionAbility | ContinuousAbility | ReplacementAbility

export function hasEffectRule(row: DraftAbility): row is TriggeredAbility | SubscriptionAbility {
  return WORKSHOP_ABILITY_FIELD.RULE in row
}

export function hasContinuousEffect(row: DraftAbility): row is ContinuousAbility {
  return row.kind === ABILITY_KIND.CONTINUOUS && WORKSHOP_ABILITY_FIELD.EFFECT in row
}

export const createAbility = {
  [ABILITY_KIND.TRIGGERED]: (id: string): TriggeredAbility => ({ id, kind: ABILITY_KIND.TRIGGERED, rule: newRule(EFFECT.DAMAGE) }),
  [ABILITY_KIND.CONTINUOUS]: (id: string): ContinuousAbility => ({
    id, kind: ABILITY_KIND.CONTINUOUS, side: EFFECT_SIDE.FRIENDLY, type: CARD_TYPES.SPELL,
    effect: CONTINUOUS_EFFECT.COST_DECREASE, amount: 1,
  }),
  [ABILITY_KIND.REPLACEMENT]: (id: string): ReplacementAbility => ({ id, kind: ABILITY_KIND.REPLACEMENT, destination: CARD_ZONE.EXILE }),
}

export function validAbilities(value: unknown, cardType: CardDefinition['type']): value is DraftAbility[] {
  if (!Array.isArray(value)) return false

  const ids = new Set<string>()
  let hasReplacement = false

  return value.every(row => {
    if (!row || typeof row.id !== 'string' || !row.id || ids.has(row.id)) return false
    if (row.template !== undefined && typeof row.template !== 'string') return false
    ids.add(row.id)

    if (row.kind === ABILITY_KIND.TRIGGERED) return validDraftEffects([row], cardType)
    if (row.kind === ABILITY_KIND.CONTINUOUS) {
      if (WORKSHOP_ABILITY_FIELD.RULE in row) return !!row.rule && isBoardEvent(row.rule.trigger) && validDraftEffects([row], CARD_TYPES.UNIT)

      return Object.values(EFFECT_SIDE).includes(row.side) && Object.values(CARD_TYPES).includes(row.type)
        && CONTINUOUS_EFFECT_IDS.includes(row.effect) && Number.isSafeInteger(row.amount) && row.amount >= MIN_CONTINUOUS_AMOUNT
    }
    if (row.kind !== ABILITY_KIND.REPLACEMENT || row.destination !== CARD_ZONE.EXILE || hasReplacement) return false

    hasReplacement = true

    return true
  })
}
