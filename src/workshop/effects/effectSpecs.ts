import { TURN_EVENTS } from '../../constants/battle/hooks.ts'
import { CARD_TYPES } from '../../constants/cards/definition.ts'
import { BOARD_POSITION_TARGET, CARD_ZONE, CONDITION, COST_OPERATION, EFFECT, EFFECT_TARGET, TRIGGER } from '../../constants/cards/effects.ts'
import { STATUS } from '../../constants/battle/mechanics.ts'
import { STAT, UNIQUE_SUMMONS_STAT } from '../../constants/battle/stats.ts'
import type { CardDefinition, CardEffect } from '../../game/cards/definition.ts'
import { officialCards } from '../../catalog/cards/index.ts'
import { isBoardPositionTarget, EFFECT_FIELD as F, EFFECT_SPECS, UNIT_TARGETS, type NumericField } from '../../game/cards/effectSpecs.ts'
export { BRANCH_KIND, EFFECT_FIELD, EFFECT_SPECS, RULE_PARAM, CREATION_ZONES as WORKSHOP_ZONES, sourceZones, nestedEffectTrigger } from '../../game/cards/effectSpecs.ts'

const T = EFFECT_TARGET
export const WORKSHOP_STATUSES = Object.values(STATUS)
export const WORKSHOP_CONDITIONS = Object.values(CONDITION)
export const WORKSHOP_TAGS = [...new Set(officialCards.flatMap(card => card.tags))].sort()
export const WORKSHOP_STATS = Object.values(STAT)
export const WORKSHOP_PROJECT_STATS = [...WORKSHOP_STATS, UNIQUE_SUMMONS_STAT]
const CARD_SOURCE_EFFECTS = new Set<string>([EFFECT.CAST_SOURCE_FROM_HAND, EFFECT.CONSUME_SOURCE_CARD, EFFECT.TRANSFORM_SELF_INTO_TARGET,
  EFFECT.ABSORB_FRIENDLY_UNITS, EFFECT.DESTROY_WEAKER_ENEMY,
  EFFECT.EFFECT_AT_SLOT])
const CARD_SOURCE_TARGETS = new Set<string>([T.SELF, T.SELF_CARD, T.ENEMY_FACING_ATTACKER, T.EVENT_SOURCE_UNIT, T.EQUIPPED_HOST, T.CONNECTED_ALLIES,
  ...Object.values(BOARD_POSITION_TARGET)])
export const HERO_EFFECT_SPECS: typeof EFFECT_SPECS = Object.fromEntries(Object.entries(EFFECT_SPECS)
  .filter(([id, spec]) => !spec.sourceCardType && !CARD_SOURCE_EFFECTS.has(id))
  .map(([id, spec]) => [id, { ...spec, targets: spec.targets.filter(target => !CARD_SOURCE_TARGETS.has(target)) }]))
export const SECONDARY_TARGETS = UNIT_TARGETS

export function availableEffectTypes(specs: typeof EFFECT_SPECS, trigger?: string, selected?: string, cardType?: CardDefinition['type']) {
  return Object.entries(specs).filter(([type, spec]) => type === selected ||
    (spec.trigger === undefined || spec.trigger === trigger) && (spec.sourceCardType === undefined || spec.sourceCardType === cardType))
    .map(([type]) => type)
}

export function numericMinimum(field: NumericField, { type, operation }: Pick<CardEffect, 'type' | 'operation'>) {
  if (field === F.ATTACK || field === F.HEALTH || type === EFFECT.CHANGE_MANA) return undefined
  if (type === EFFECT.SET_CARD_COST) return operation === COST_OPERATION.ADD ? undefined : 0

  return field === F.MINIMUM_COST ? 0 : 1
}

export function availableTriggers(type: CardDefinition['type']): string[] {
  const common = [TRIGGER.PLAY, TRIGGER.DRAW, TRIGGER.DISCARD, TRIGGER.DISCARD_WHILE_HELD, TRIGGER.EXILE]

  if (type === CARD_TYPES.PROJECT) return [...common, TRIGGER.PROJECT]
  if (type === CARD_TYPES.EQUIPMENT) return [...common, TRIGGER.EQUIP, TRIGGER.UNEQUIP, ...TURN_EVENTS]

  return type === CARD_TYPES.UNIT ? [...common, TRIGGER.ENTER, TRIGGER.DEATH, ...TURN_EVENTS,
    TRIGGER.KILLED_BY_ATTACK, TRIGGER.COMBAT_DEATH, TRIGGER.ATTACKING, TRIGGER.ATTACK_TARGETED, TRIGGER.ATTACK_RESOLVED,
    TRIGGER.COMBAT_RESOLVED, TRIGGER.COMBAT_SURVIVED, TRIGGER.ATTACK_SURVIVED,
    TRIGGER.TAKE_DAMAGE, TRIGGER.FRIENDLY_CARD_PLAYED, TRIGGER.FRIENDLY_SPELL_PLAYED, TRIGGER.FRIENDLY_UNIT_ATTACK, TRIGGER.FRIENDLY_UNIT_DEATH] : common
}

const SOURCE_EVENTS = new Set<string>([TRIGGER.ATTACKING, TRIGGER.ATTACK_TARGETED, TRIGGER.ATTACK_RESOLVED, TRIGGER.ATTACK_SURVIVED,
  TRIGGER.COMBAT_RESOLVED, TRIGGER.COMBAT_SURVIVED, TRIGGER.KILLED_BY_ATTACK, TRIGGER.COMBAT_DEATH, TRIGGER.TAKE_DAMAGE])
const OFF_BOARD_TRIGGERS = new Set<string>([TRIGGER.DRAW, TRIGGER.DISCARD, TRIGGER.DISCARD_WHILE_HELD, TRIGGER.EXILE, TRIGGER.DEATH, TRIGGER.KILLED_BY_ATTACK, TRIGGER.COMBAT_DEATH])

export function availableTargets(targets: readonly string[], trigger?: string, cardType?: CardDefinition['type'], rule?: CardEffect) {
  const handBuff = trigger === TRIGGER.DISCARD_WHILE_HELD && cardType === CARD_TYPES.UNIT
    || rule?.activeZone === CARD_ZONE.HAND && trigger === TRIGGER.FRIENDLY_UNIT_DEATH
  const equipmentBuff = cardType === CARD_TYPES.EQUIPMENT && trigger === TRIGGER.EQUIP
  const cardBuff = rule?.type === EFFECT.BUFF && (handBuff || equipmentBuff)
  const candidates = cardBuff ? [...targets.filter(target => target !== T.SELF), T.SELF_CARD] : targets
  const boardSource = (!cardType || cardType === CARD_TYPES.UNIT) && rule?.activeZone !== CARD_ZONE.HAND
    && (trigger === undefined || !OFF_BOARD_TRIGGERS.has(trigger))

  const hasHost = trigger === TRIGGER.EQUIP || trigger === TRIGGER.UNEQUIP
    || (cardType === CARD_TYPES.EQUIPMENT && TURN_EVENTS.some(event => event === trigger))

  return candidates.filter(target => (target !== T.SELF || !cardType || cardType === CARD_TYPES.UNIT)
    && (target !== T.SELF_CARD || rule?.type !== EFFECT.REDUCE_RANDOM_HAND_COST || trigger === TRIGGER.DISCARD_WHILE_HELD || trigger === TRIGGER.DRAW)
    && (boardSource || !isBoardPositionTarget(target))
    && (target !== T.ENEMY_FACING_ATTACKER || trigger === TRIGGER.FRIENDLY_UNIT_ATTACK)
    && (target !== T.EVENT_SOURCE_UNIT || SOURCE_EVENTS.has(trigger ?? ''))
    && (target !== T.EQUIPPED_HOST || hasHost))
}

export function referenceCards(type: string, catalog: readonly CardDefinition[] = officialCards) {
  return type === EFFECT.SUMMON ? catalog.filter(card => card.type === CARD_TYPES.UNIT) : catalog
}
