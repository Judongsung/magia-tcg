import { MECHANICS } from '../../constants/battle/mechanics.ts'
import type { CardDefinition, CardEffect } from './definition.ts'
import { BATTLE_RULES } from '../../constants/battle/rules.ts'
import { BOARD_POSITION_TARGET, CARD_BUFF_ZONES, CARD_ZONE, EFFECT, EFFECT_TARGET, TARGET_PREFIX, TRIGGER } from '../../constants/cards/effects.ts'
import { CARD_TYPES } from '../../constants/cards/definition.ts'
import { MAX_EFFECT_CARD_COUNT } from '../../constants/workshop.ts'

export const EFFECT_FIELD = {
  AMOUNT: 'amount', ATTACK: 'attack', HEALTH: 'health', STACKS: 'stacks', MINIMUM_COST: 'minimumCost',
  DURATION: 'duration', MULTIPLIER: 'multiplier', OFFER_COUNT: 'offerCount',
  SLOT: 'slot',
} as const
const F = EFFECT_FIELD
const T = EFFECT_TARGET
export const UNIT_TARGETS = [T.CHOSEN_ENEMY_UNIT, T.CHOSEN_FRIENDLY_UNIT, T.ENEMY_UNITS, T.FRIENDLY_UNITS,
  T.SELF, T.RANDOM_ENEMY_UNIT, T.RANDOM_FRIENDLY_UNIT, T.RANDOM_UNIT, T.OTHER_FRIENDLY_UNIT, T.OTHER_UNIT, T.OTHER_FRIENDLY_UNITS, T.CONNECTED_ALLIES, T.ALLIES_IN_FORMATION, T.ENEMY_FACING_ATTACKER, T.CHOSEN_ANY_ENEMY_UNIT, T.ENEMIES_FACING_ALLIES,
  T.DAMAGED_FRIENDLY_UNITS, T.CHOSEN_DAMAGED_FRIENDLY_UNIT, T.RECOVERABLE_FRIENDLY, T.POISONED_FRIENDLY,
  T.POISONED_ENEMY, T.CONNECTED_ENEMY, T.EVENT_SOURCE_UNIT, T.EQUIPPED_HOST, ...Object.values(BOARD_POSITION_TARGET)]
const HERO_TARGETS = [T.FRIENDLY_HERO, T.ENEMY_HERO, T.RANDOM_HERO]
const CHARACTERS = [...UNIT_TARGETS, ...HERO_TARGETS, T.RANDOM_ENEMY, T.CHOSEN_ENEMY, T.ENEMY_OR_DAMAGED_HERO]

export function isBoardPositionTarget(target?: string) {
  return Object.values(BOARD_POSITION_TARGET).some(position => position === target)
}

export function cardBuffZone(target?: string) {
  return target && Object.hasOwn(CARD_BUFF_ZONES, target) ? CARD_BUFF_ZONES[target] : undefined
}

export function isChosenTarget(selector?: string) {
  return Boolean(selector?.startsWith(TARGET_PREFIX.CHOSEN) && selector !== EFFECT_TARGET.FRIENDLY_EMPTY_SLOT)
}

export function isChosenUnitTarget(selector?: string) {
  return isChosenTarget(selector) && CHARACTERS.some(target => target === selector)
}

const HAND = [T.RANDOM_HAND_CARD, T.CHOSEN_HAND_CARD]
const MOVABLE = [...UNIT_TARGETS, ...HAND, T.SELF_CARD, T.GRAVEYARD_CARD, T.GRAVEYARD_UNIT, T.RANDOM_GRAVEYARD_CARD, T.EXILED_CARD, T.ENEMY_EQUIPMENT, T.FRIENDLY_EQUIPMENT]
const MULTI_TARGET_EFFECTS = new Set<string>([
  EFFECT.SACRIFICE_UNIT, EFFECT.BUFF, EFFECT.GRANT_TAG, EFFECT.GRANT_RANDOM_TAGS, EFFECT.DAMAGE, EFFECT.REPAIR, EFFECT.SET_HEALTH,
  EFFECT.APPLY_STATUS, EFFECT.EXILE, EFFECT.MOVE_CARD, EFFECT.REDUCE_RANDOM_HAND_COST,
])

export function supportsMultipleTargets(rule: CardEffect) {
  if (!MULTI_TARGET_EFFECTS.has(rule.type) || rule.secondaryTarget || !isChosenTarget(rule.target)) return false

  return UNIT_TARGETS.some(target => target === rule.target) || rule.target === T.CHOSEN_HAND_CARD
    || rule.target === T.GRAVEYARD_CARD || rule.target === T.GRAVEYARD_UNIT || rule.target === T.EXILED_CARD
}

export const BRANCH_KIND = { UNIT: 'unit', HERO: 'hero' } as const
export const RULE_PARAM = {
  EFFECTS: 'effects',
  TO: 'to', FROM_ZONES: 'fromZones', TO_CARD: 'toCardId', CARDS: 'cardIds', STATUS: 'status', TAG: 'tag', TAG_POOL: 'tagPool',
  SECONDARY: 'secondaryTarget', SIDE: 'side', ZONE: 'zone', OPTIONS: 'options', BRANCHES: 'branches',
  COST_OPERATION: 'operation',
  CARD_SOURCE: 'cardSource', COMPARISON: 'comparison',
  REACTION_TRIGGER: 'reactionTrigger',
} as const

export type NumericField = typeof EFFECT_FIELD[keyof typeof EFFECT_FIELD]
interface EffectSpec {
  targets: string[]
  numbers: NumericField[]
  trigger?: string
  sourceCardType?: CardDefinition['type']
  numberDefaults?: Partial<Record<NumericField, number>>
  defaultTarget?: string
  referencesCard?: boolean
  optionalEffects?: boolean
  optionalSecondary?: boolean
  maxCount?: number
  params?: (typeof RULE_PARAM[keyof typeof RULE_PARAM])[]
}

const P = RULE_PARAM
const simple: EffectSpec = { targets: [], numbers: [] }
const count = { targets: [], numbers: [F.AMOUNT], numberDefaults: { [F.AMOUNT]: 1 }, maxCount: MAX_EFFECT_CARD_COUNT }
const definitions: Record<typeof EFFECT[keyof typeof EFFECT], EffectSpec> = {
  [EFFECT.REPEAT]: { ...simple, params: [P.EFFECTS] },
  [EFFECT.REACT_THIS_TURN]: { ...simple, params: [P.REACTION_TRIGGER, P.EFFECTS] },
  [EFFECT.REACT_TO_CARDS_THIS_TURN]: { ...simple, params: [P.EFFECTS] },
  [EFFECT.SCHEDULE_TURN_START]: { ...simple, params: [P.SIDE, P.EFFECTS] },
  [EFFECT.CHANGE_MANA]: { ...simple, numbers: [F.AMOUNT] },
  [EFFECT.SPEND_ALL_MANA]: simple,
  [EFFECT.SHUFFLE_BOARD]: { ...simple, params: [P.SIDE] },
  [EFFECT.REQUEST_VICTORY]: simple,
  [EFFECT.ADD_ATTACK_POWER]: { ...simple, numbers: [F.AMOUNT], trigger: TRIGGER.ATTACKING },
  [EFFECT.RANDOM_ATTACK_RAMPAGE]: { targets: UNIT_TARGETS, numbers: [] },
  [EFFECT.ADD_VALUE_MODIFIER]: simple,
  [EFFECT.SET_CARD_COST]: { ...simple, referencesCard: true, numbers: [F.AMOUNT], params: [P.SIDE, P.COST_OPERATION] },
  [EFFECT.DAMAGE]: { targets: CHARACTERS, numbers: [F.AMOUNT] },
  [EFFECT.HEAL]: { targets: HERO_TARGETS, numbers: [F.AMOUNT] },
  [EFFECT.REPAIR]: { targets: UNIT_TARGETS, numbers: [F.AMOUNT] },
  [EFFECT.SET_HEALTH]: { targets: UNIT_TARGETS, numbers: [F.AMOUNT] },
  [EFFECT.DRAW]: { ...count, numberDefaults: undefined },
  [EFFECT.CAST_SOURCE_FROM_HAND]: simple,
  [EFFECT.DRAW_TO_HAND_LIMIT]: simple,
  [EFFECT.GAIN_EMPTY_MANA_CRYSTAL]: { ...simple, numbers: [F.AMOUNT] },
  [EFFECT.BUFF]: { numberDefaults: { [F.ATTACK]: 0, [F.HEALTH]: 0 }, targets: [...UNIT_TARGETS, T.HAND_UNITS, T.RANDOM_HAND_UNIT, T.DECK_UNITS], numbers: [F.ATTACK, F.HEALTH] },
  [EFFECT.APPLY_STATUS]: { numberDefaults: { [F.STACKS]: 1 }, targets: CHARACTERS, numbers: [F.STACKS], params: [P.STATUS] },
  [EFFECT.CREATE_CARD]: { ...count, referencesCard: true, params: [P.ZONE, P.SIDE] },
  [EFFECT.CREATE_ADJUSTED_CARD]: { ...count, referencesCard: true, params: [P.ZONE, P.SIDE, P.CARD_SOURCE] },
  [EFFECT.CREATE_RANDOM_CARD]: { ...count, params: [P.ZONE, P.SIDE] },
  [EFFECT.SUMMON]: { ...count, defaultTarget: T.FRIENDLY_EMPTY_SLOT, referencesCard: true, params: [P.SIDE] },
  [EFFECT.SEARCH_CARD]: { ...simple, referencesCard: true, params: [P.FROM_ZONES, P.TO] },
  [EFFECT.REVEAL_ENEMY_HAND]: simple,
  [EFFECT.GRANT_RANDOM_TAGS]: { targets: UNIT_TARGETS, numbers: [F.AMOUNT], params: [P.TAG_POOL] },
  [EFFECT.GRANT_TAG]: { targets: UNIT_TARGETS, numbers: [], params: [P.TAG] },
  [EFFECT.CONNECT]: { targets: UNIT_TARGETS, numbers: [], params: [P.SECONDARY] },
  [EFFECT.REDIRECT_ATTACK]: { targets: [T.OTHER_FRIENDLY_UNIT], numbers: [], trigger: TRIGGER.PLAY, sourceCardType: CARD_TYPES.UNIT },
  [EFFECT.REMOVE_STATUS]: { targets: CHARACTERS, numbers: [], params: [P.STATUS] },
  [EFFECT.REMOVE_NEGATIVE_STATUSES]: { targets: CHARACTERS, numbers: [] },
  [EFFECT.EXTEND_STATUS]: { numberDefaults: { [F.DURATION]: 0 }, targets: CHARACTERS, numbers: [F.DURATION], params: [P.STATUS] },
  [EFFECT.DAMAGE_FROM_STATUS]: { numberDefaults: { [F.MULTIPLIER]: 1 }, targets: CHARACTERS, numbers: [F.MULTIPLIER], params: [P.STATUS] },
  [EFFECT.MOVE_CARD]: { targets: MOVABLE, numbers: [], params: [P.TO] },
  [EFFECT.EXILE]: { targets: MOVABLE, numbers: [], params: [P.SECONDARY], optionalSecondary: true },
  [EFFECT.DELAY_EXILE_RETURN]: { ...simple, numbers: [F.DURATION], params: [P.SIDE] },
  [EFFECT.DESTROY_AND_EXILE]: { targets: UNIT_TARGETS, numbers: [] },
  [EFFECT.DESTROY_EQUIPMENT]: { targets: [T.ENEMY_EQUIPMENT,T.FRIENDLY_EQUIPMENT], numbers: [] },
  [EFFECT.DESTROY_WEAKER_ENEMY]: { targets: [T.CHOSEN_WEAKER_ENEMY_UNIT, T.WEAKER_ENEMY_UNITS], numbers: [], params: [P.COMPARISON] },
  [EFFECT.SACRIFICE_UNIT]: { targets: [T.CHOSEN_FRIENDLY_UNIT,T.SELF,T.OTHER_FRIENDLY_UNIT,T.OTHER_FRIENDLY_UNITS], numbers: [],
    params: [P.EFFECTS], optionalEffects: true },
  [EFFECT.CONSUME_SOURCE_CARD]: simple,
  [EFFECT.COUNT_HAND_CARDS]: { ...simple, referencesCard: true },
  [EFFECT.CONSUME_HAND_CARD]: { ...count, referencesCard: true },
  [EFFECT.CONSUME_SELECTED_CARDS]: { ...simple, params: [P.CARDS] },
  [EFFECT.BRANCH_BY_TARGET_KIND]: { targets: [T.ENEMY_OR_DAMAGED_HERO], numbers: [], params: [P.BRANCHES] },
  [EFFECT.REDUCE_RANDOM_HAND_COST]: { numberDefaults: { [F.AMOUNT]: 1, [F.MINIMUM_COST]: 0 }, defaultTarget: T.RANDOM_HAND_CARD, targets: [...HAND, T.SELF_CARD], numbers: [F.AMOUNT,F.MINIMUM_COST] },
  [EFFECT.DISCOVER_CARD]: { numberDefaults: { [F.OFFER_COUNT]: MECHANICS.DISCOVER_COUNT }, ...simple, numbers: [F.OFFER_COUNT], maxCount: MAX_EFFECT_CARD_COUNT },
  [EFFECT.CHOOSE_ONE]: { ...simple, params: [P.OPTIONS] },
  [EFFECT.RANDOM_EFFECT]: { ...count, params: [P.OPTIONS] },
  [EFFECT.TRANSFORM_ZONE_CARDS]: { ...simple, params: [P.FROM_ZONES,P.TO_CARD] },
  [EFFECT.TRANSFORM_SELF_INTO_TARGET]: { targets: UNIT_TARGETS, numbers: [] },
  [EFFECT.ABSORB_FRIENDLY_UNITS]: simple,
  [EFFECT.READY_ATTACKED_UNITS]: { targets: UNIT_TARGETS, numbers: [] },
  [EFFECT.SUMMON_TO_DESIGNATED_SLOTS]: count,
  [EFFECT.DISCARD_FROM_HAND]: simple,
  [EFFECT.REVIVE_TO_DESIGNATED_SLOTS]: { ...count, numberDefaults: { [F.AMOUNT]: MECHANICS.DEFAULT_REVIVE_COUNT } },
  [EFFECT.EFFECT_AT_SLOT]: { ...simple, numbers: [F.SLOT], maxCount: BATTLE_RULES.BOARD_SLOTS, params: [P.EFFECTS] },
}
export const EFFECT_SPECS: Record<string, EffectSpec> = definitions

export function nestedEffectTrigger({ type, reactionTrigger }: CardEffect, trigger?: string) {
  if (type === EFFECT.REACT_THIS_TURN) return reactionTrigger
  if (type === EFFECT.SACRIFICE_UNIT || type === EFFECT.EFFECT_AT_SLOT || type === EFFECT.REPEAT) return trigger

  return type === EFFECT.REACT_TO_CARDS_THIS_TURN ? TRIGGER.FRIENDLY_CARD_PLAYED : TRIGGER.TURN_START
}

export const CREATION_ZONES = [CARD_ZONE.HAND, CARD_ZONE.DECK]

export function sourceZones(type: string): string[] {
  return type === EFFECT.TRANSFORM_ZONE_CARDS ? CREATION_ZONES : [CARD_ZONE.HAND, CARD_ZONE.DECK, CARD_ZONE.GRAVEYARD, CARD_ZONE.EXILE]
}

export function supportsSummonTransform({ type, to }: CardEffect) {
  return type === EFFECT.SUMMON || (type === EFFECT.SEARCH_CARD || type === EFFECT.MOVE_CARD) && to === CARD_ZONE.BOARD
}
