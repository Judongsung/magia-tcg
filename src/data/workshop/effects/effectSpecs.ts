import { CARD_TYPES } from '../../../constants/cards/definition.ts'
import { CARD_ZONE, CONDITION, COST_OPERATION, EFFECT, EFFECT_TARGET, TRIGGER } from '../../../constants/cards/effects.ts'
import { STATUS } from '../../../constants/battle/mechanics.ts'
import { STAT } from '../../../constants/battle/stats.ts'
import { MAX_EFFECT_CARD_COUNT } from '../../../constants/workshop.ts'
import type { CardDefinition, CardEffect } from '../../../game/cards/definition.ts'
import { officialCards } from '../../cards/index.ts'

export const EFFECT_FIELD = {
  AMOUNT: 'amount', ATTACK: 'attack', HEALTH: 'health', STACKS: 'stacks', MINIMUM_COST: 'minimumCost',
  DURATION: 'duration', MULTIPLIER: 'multiplier', OFFER_COUNT: 'offerCount', BASE_AMOUNT: 'baseAmount',
  PER_CARD: 'perCard', LEFT_ATTACK: 'leftAttack', RIGHT_HEALTH: 'rightHealth', COOLING_DURATION: 'coolingDuration',
} as const
const F = EFFECT_FIELD
const T = EFFECT_TARGET
const UNIT_TARGETS = [T.CHOSEN_ENEMY_UNIT, T.CHOSEN_FRIENDLY_UNIT, T.ENEMY_UNITS, T.FRIENDLY_UNITS,
  T.SELF, T.RANDOM_ENEMY_UNIT, T.RANDOM_FRIENDLY_UNIT, T.RANDOM_UNIT, T.OTHER_FRIENDLY_UNIT, T.OTHER_UNIT, T.OTHER_FRIENDLY_UNITS, T.CONNECTED_ALLIES,
  T.DAMAGED_FRIENDLY_UNITS, T.CHOSEN_DAMAGED_FRIENDLY_UNIT, T.RECOVERABLE_FRIENDLY, T.POISONED_FRIENDLY,
  T.POISONED_ENEMY, T.CONNECTED_ENEMY, T.EVENT_SOURCE_UNIT, T.EQUIPPED_HOST]
const HERO_TARGETS = [T.FRIENDLY_HERO, T.ENEMY_HERO, T.RANDOM_HERO]
const CHARACTERS = [...UNIT_TARGETS, ...HERO_TARGETS, T.RANDOM_ENEMY, T.CHOSEN_ENEMY, T.ENEMY_OR_DAMAGED_HERO]
const HAND = [T.RANDOM_HAND_CARD, T.CHOSEN_HAND_CARD]
const MOVABLE = [...UNIT_TARGETS, ...HAND, T.SELF_CARD, T.GRAVEYARD_UNIT, T.RANDOM_GRAVEYARD_CARD, T.EXILED_CARD, T.ENEMY_EQUIPMENT, T.FRIENDLY_EQUIPMENT]
export const WORKSHOP_STATUSES = Object.values(STATUS)
export const WORKSHOP_ZONES = [CARD_ZONE.HAND, CARD_ZONE.DECK]
export const WORKSHOP_CONDITIONS = Object.values(CONDITION)
export const WORKSHOP_TAGS = [...new Set(officialCards.flatMap(card => card.tags))].sort()
export const WORKSHOP_STATS = Object.values(STAT)
export const BRANCH_KIND = { UNIT: 'unit', HERO: 'hero' } as const
export const RULE_PARAM = {
  EFFECTS: 'effects',
  TO: 'to', FROM_ZONES: 'fromZones', TO_CARD: 'toCardId', CARDS: 'cardIds', STATUS: 'status', TAG: 'tag',
  SECONDARY: 'secondaryTarget', SIDE: 'side', ZONE: 'zone', OPTIONS: 'options', BRANCHES: 'branches',
  COST_OPERATION: 'operation',
  REACTION_TRIGGER: 'reactionTrigger',
} as const

type NumericField = typeof EFFECT_FIELD[keyof typeof EFFECT_FIELD]
interface EffectSpec {
  targets: string[]
  numbers: NumericField[]
  referencesCard?: boolean
  maxCount?: number
  params?: (typeof RULE_PARAM[keyof typeof RULE_PARAM])[]
}

const P = RULE_PARAM
const simple: EffectSpec = { targets: [], numbers: [] }
const count = { targets: [], numbers: [F.AMOUNT], maxCount: MAX_EFFECT_CARD_COUNT }
const definitions: Record<typeof EFFECT[keyof typeof EFFECT], EffectSpec> = {
  [EFFECT.REACT_THIS_TURN]: { ...simple, params: [P.REACTION_TRIGGER, P.EFFECTS] },
  [EFFECT.REACT_TO_CARDS_THIS_TURN]: { ...simple, params: [P.EFFECTS] },
  [EFFECT.SCHEDULE_TURN_START]: { ...simple, params: [P.SIDE, P.EFFECTS] },
  [EFFECT.CHANGE_MANA]: { ...simple, numbers: [F.AMOUNT] },
  [EFFECT.SHUFFLE_BOARD]: { ...simple, params: [P.SIDE] },
  [EFFECT.REQUEST_VICTORY]: simple,
  [EFFECT.RANDOM_ATTACK_RAMPAGE]: { targets: UNIT_TARGETS, numbers: [] },
  [EFFECT.ADD_VALUE_MODIFIER]: simple,
  [EFFECT.SET_CARD_COST]: { ...simple, referencesCard: true, numbers: [F.AMOUNT], params: [P.SIDE, P.COST_OPERATION] },
  [EFFECT.DAMAGE]: { targets: CHARACTERS, numbers: [F.AMOUNT] },
  [EFFECT.HEAL]: { targets: HERO_TARGETS, numbers: [F.AMOUNT] },
  [EFFECT.REPAIR]: { targets: UNIT_TARGETS, numbers: [F.AMOUNT] },
  [EFFECT.DRAW]: count,
  [EFFECT.CAST_SOURCE_FROM_HAND]: simple,
  [EFFECT.DRAW_TO_HAND_LIMIT]: simple,
  [EFFECT.GAIN_EMPTY_MANA_CRYSTAL]: { ...simple, numbers: [F.AMOUNT] },
  [EFFECT.BUFF]: { targets: [...UNIT_TARGETS, T.HAND_UNITS], numbers: [F.ATTACK, F.HEALTH] },
  [EFFECT.APPLY_STATUS]: { targets: CHARACTERS, numbers: [F.STACKS], params: [P.STATUS] },
  [EFFECT.CREATE_CARD]: { ...count, referencesCard: true, params: [P.ZONE, P.SIDE] },
  [EFFECT.CREATE_RANDOM_CARD]: { ...count, params: [P.ZONE, P.SIDE] },
  [EFFECT.SUMMON]: { ...count, referencesCard: true, params: [P.SIDE] },
  [EFFECT.SEARCH_CARD]: { ...simple, referencesCard: true, params: [P.FROM_ZONES, P.TO] },
  [EFFECT.REVEAL_ENEMY_HAND]: simple,
  [EFFECT.GRANT_TAG]: { targets: UNIT_TARGETS, numbers: [], params: [P.TAG] },
  [EFFECT.CONNECT]: { targets: UNIT_TARGETS, numbers: [], params: [P.SECONDARY] },
  [EFFECT.REMOVE_STATUS]: { targets: CHARACTERS, numbers: [], params: [P.STATUS] },
  [EFFECT.REMOVE_NEGATIVE_STATUSES]: { targets: CHARACTERS, numbers: [] },
  [EFFECT.EXTEND_STATUS]: { targets: CHARACTERS, numbers: [F.DURATION], params: [P.STATUS] },
  [EFFECT.DAMAGE_FROM_STATUS]: { targets: CHARACTERS, numbers: [F.MULTIPLIER], params: [P.STATUS] },
  [EFFECT.MOVE_CARD]: { targets: MOVABLE, numbers: [], params: [P.TO] },
  [EFFECT.EXILE]: { targets: MOVABLE, numbers: [] },
  [EFFECT.DESTROY_EQUIPMENT]: { targets: [T.ENEMY_EQUIPMENT,T.FRIENDLY_EQUIPMENT], numbers: [] },
  [EFFECT.SACRIFICE_UNIT]: { targets: [T.CHOSEN_FRIENDLY_UNIT,T.SELF,T.OTHER_FRIENDLY_UNIT], numbers: [] },
  [EFFECT.CONSUME_SOURCE_CARD]: simple,
  [EFFECT.CONSUME_HAND_CARD]: { ...count, referencesCard: true },
  [EFFECT.CONSUME_HAND_FUEL_FOR_DAMAGE]: { targets: CHARACTERS, numbers: [F.BASE_AMOUNT,F.PER_CARD], params: [P.CARDS] },
  [EFFECT.BRANCH_BY_TARGET_KIND]: { targets: [T.ENEMY_OR_DAMAGED_HERO], numbers: [], params: [P.BRANCHES] },
  [EFFECT.REDUCE_RANDOM_HAND_COST]: { targets: HAND, numbers: [F.AMOUNT,F.MINIMUM_COST] },
  [EFFECT.DISCOVER_CARD]: { ...simple, numbers: [F.OFFER_COUNT], maxCount: MAX_EFFECT_CARD_COUNT },
  [EFFECT.CREATE_CARD_IF_TARGET_SURVIVES]: { ...count, targets: UNIT_TARGETS, referencesCard: true, params: [P.ZONE,P.SIDE] },
  [EFFECT.CHOOSE_ONE]: { ...simple, params: [P.OPTIONS] },
  [EFFECT.RANDOM_EFFECT]: { ...count, params: [P.OPTIONS] },
  [EFFECT.TRANSFORM_ZONE_CARDS]: { ...simple, params: [P.FROM_ZONES,P.TO_CARD] },
  [EFFECT.TRANSFORM_SELF_INTO_TARGET]: { targets: UNIT_TARGETS, numbers: [] },
  [EFFECT.ABSORB_FRIENDLY_UNITS]: simple,
  [EFFECT.DIRECTIONAL_BLESSING]: { ...simple, numbers: [F.LEFT_ATTACK,F.RIGHT_HEALTH,F.COOLING_DURATION] },
  [EFFECT.BUFF_ALL_BY_ENGINEER_HEART_COUNT]: simple,
  [EFFECT.TEMPORARY_EXILE_FACING_ENGINEER_HEARTS]: simple,
  [EFFECT.ENGINEER_HEART_CODE_CYCLE]: simple,
  [EFFECT.REVIVE_ENGINEER_HEARTS]: count,
  [EFFECT.ENGINEER_HEART_UNITED_STAR]: simple,
}
export const EFFECT_SPECS: Record<string, EffectSpec> = definitions
const CARD_SOURCE_EFFECTS = new Set<string>([EFFECT.CAST_SOURCE_FROM_HAND, EFFECT.CONSUME_SOURCE_CARD, EFFECT.TRANSFORM_SELF_INTO_TARGET,
  EFFECT.ABSORB_FRIENDLY_UNITS, EFFECT.DIRECTIONAL_BLESSING, EFFECT.ENGINEER_HEART_CODE_CYCLE, EFFECT.ENGINEER_HEART_UNITED_STAR])
const CARD_SOURCE_TARGETS = new Set<string>([T.SELF, T.SELF_CARD, T.EVENT_SOURCE_UNIT, T.EQUIPPED_HOST, T.CONNECTED_ALLIES])
export const HERO_EFFECT_SPECS: typeof EFFECT_SPECS = Object.fromEntries(Object.entries(EFFECT_SPECS)
  .filter(([id]) => !CARD_SOURCE_EFFECTS.has(id))
  .map(([id, spec]) => [id, { ...spec, targets: spec.targets.filter(target => !CARD_SOURCE_TARGETS.has(target)) }]))
export const SECONDARY_TARGETS = UNIT_TARGETS

export function numericMinimum(field: NumericField, { type, operation }: Pick<CardEffect, 'type' | 'operation'>) {
  if (field === F.ATTACK || field === F.HEALTH || type === EFFECT.CHANGE_MANA) return undefined
  if (type === EFFECT.SET_CARD_COST) return operation === COST_OPERATION.ADD ? undefined : 0

  return field === F.MINIMUM_COST ? 0 : 1
}

export function availableTriggers(type: CardDefinition['type']): string[] {
  const common = [TRIGGER.PLAY, TRIGGER.DRAW, TRIGGER.EXILE]

  if (type === CARD_TYPES.PROJECT) return [...common, TRIGGER.PROJECT]
  if (type === CARD_TYPES.EQUIPMENT) return [...common, TRIGGER.EQUIP, TRIGGER.UNEQUIP]

  return type === CARD_TYPES.UNIT ? [...common, TRIGGER.ENTER, TRIGGER.DEATH, TRIGGER.TURN_START, TRIGGER.TURN_END,
    TRIGGER.KILLED_BY_ATTACK, TRIGGER.COMBAT_DEATH, TRIGGER.ATTACK_TARGETED, TRIGGER.ATTACK_RESOLVED,
    TRIGGER.COMBAT_RESOLVED, TRIGGER.COMBAT_SURVIVED, TRIGGER.ATTACK_SURVIVED,
    TRIGGER.TAKE_DAMAGE, TRIGGER.FRIENDLY_CARD_PLAYED, TRIGGER.FRIENDLY_SPELL_PLAYED, TRIGGER.FRIENDLY_UNIT_DEATH] : common
}

const SOURCE_EVENTS = new Set<string>([TRIGGER.ATTACK_TARGETED, TRIGGER.ATTACK_RESOLVED, TRIGGER.ATTACK_SURVIVED,
  TRIGGER.COMBAT_RESOLVED, TRIGGER.COMBAT_SURVIVED, TRIGGER.KILLED_BY_ATTACK, TRIGGER.COMBAT_DEATH, TRIGGER.TAKE_DAMAGE])

export function availableTargets(targets: readonly string[], trigger?: string, cardType?: CardDefinition['type'], rule?: CardEffect) {
  const handBuff = rule?.type === EFFECT.BUFF && rule.activeZone === CARD_ZONE.HAND && trigger === TRIGGER.FRIENDLY_UNIT_DEATH
  const candidates = handBuff ? [...targets.filter(target => target !== T.SELF), T.SELF_CARD] : targets

  return candidates.filter(target => (target !== T.SELF || !cardType || cardType === CARD_TYPES.UNIT)
    && (target !== T.EVENT_SOURCE_UNIT || SOURCE_EVENTS.has(trigger ?? ''))
    && (target !== T.EQUIPPED_HOST || trigger === TRIGGER.EQUIP || trigger === TRIGGER.UNEQUIP))
}

export function referenceCards(type: string, catalog: readonly CardDefinition[] = officialCards) {
  return type === EFFECT.SUMMON ? catalog.filter(card => card.type === CARD_TYPES.UNIT) : catalog
}

export function nestedEffectTrigger({ type, reactionTrigger }: CardEffect) {
  if (type === EFFECT.REACT_THIS_TURN) return reactionTrigger

  return type === EFFECT.REACT_TO_CARDS_THIS_TURN ? TRIGGER.FRIENDLY_CARD_PLAYED : TRIGGER.TURN_START
}

export function sourceZones(type: string): string[] {
  return type === EFFECT.TRANSFORM_ZONE_CARDS ? WORKSHOP_ZONES : [CARD_ZONE.HAND, CARD_ZONE.DECK, CARD_ZONE.GRAVEYARD, CARD_ZONE.EXILE]
}
