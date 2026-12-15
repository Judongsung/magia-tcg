import { CARD_ZONE, EFFECT } from '../../constants/cards/effects.ts'
import type { CardEffect } from './definition.ts'

const FLAG = {
  DISCARD_AT_TURN_END: 'discardAtTurnEnd', SHUFFLE: 'shuffle', RECOVER: 'allowExileRecovery', REPLACE: 'replaceIfBoardFull',
  BYPASS: 'bypassAdmission', EQUIPPED: 'onlyIfEquipped', TEMPORARY: 'temporaryExile',
  EXCLUDE_SOURCE: 'excludeSource', UNTIL_LEAVES_HAND: 'untilLeavesHand',
  COMBINE_SEARCH_ZONES: 'combineSearchZones', AUTO_PLACE: 'autoPlace',
} as const
const NUMBER = {
  INCREASE: 'costIncrease',
  DISCOUNT: 'costReduction', MIN_COST: 'minimumCost',
  NEXT_DISCOUNT: 'nextUseCostReduction', NEXT_MIN: 'nextUseMinimumCost',
} as const

interface Modifiers {
  flags?: (typeof FLAG[keyof typeof FLAG])[]
  numbers?: (typeof NUMBER[keyof typeof NUMBER])[]
  filter?: boolean
}

const create: Modifiers = { flags: [FLAG.SHUFFLE, FLAG.DISCARD_AT_TURN_END], numbers: [NUMBER.DISCOUNT, NUMBER.MIN_COST] }
const move: Modifiers = { flags: [FLAG.RECOVER, FLAG.REPLACE, FLAG.AUTO_PLACE, FLAG.DISCARD_AT_TURN_END], numbers: [NUMBER.NEXT_DISCOUNT, NUMBER.NEXT_MIN], filter: true }

export function supportsTurnEndDiscard(rule: CardEffect) {
  return rule.type === EFFECT.DRAW || rule.to === CARD_ZONE.HAND || rule.zone === CARD_ZONE.HAND
}

export function modifierFlags(rule: CardEffect) {
  return EFFECT_MODIFIERS[rule.type]?.flags?.filter(flag =>
    flag !== FLAG.DISCARD_AT_TURN_END || supportsTurnEndDiscard(rule))
}

export const EFFECT_MODIFIERS: Record<string, Modifiers> = {
  [EFFECT.DAMAGE]: {},
  [EFFECT.REDUCE_RANDOM_HAND_COST]: { flags: [FLAG.UNTIL_LEAVES_HAND] },
  [EFFECT.DRAW]: { flags: [FLAG.DISCARD_AT_TURN_END] },
  [EFFECT.GRANT_RANDOM_TAGS]: { filter: true },
  [EFFECT.SUMMON_TO_DESIGNATED_SLOTS]: { filter: true },
  [EFFECT.REVIVE_TO_DESIGNATED_SLOTS]: { filter: true },
  [EFFECT.READY_ATTACKED_UNITS]: { filter: true },
  [EFFECT.CREATE_CARD]: { flags: create.flags },
  [EFFECT.CREATE_ADJUSTED_CARD]: { ...create, numbers: [NUMBER.INCREASE, NUMBER.DISCOUNT, NUMBER.MIN_COST] },
  [EFFECT.CREATE_RANDOM_CARD]: { ...create, filter: true },
  [EFFECT.SUMMON]: { flags: [FLAG.BYPASS] },
  [EFFECT.REPAIR]: { filter: true },
  [EFFECT.SET_HEALTH]: { filter: true },
  [EFFECT.GRANT_TAG]: { flags: [FLAG.EQUIPPED], filter: true },
  [EFFECT.SEARCH_CARD]: { flags: [...(move.flags ?? []), FLAG.COMBINE_SEARCH_ZONES, FLAG.EXCLUDE_SOURCE],
    numbers: [NUMBER.DISCOUNT, NUMBER.MIN_COST], filter: true },
  [EFFECT.MOVE_CARD]: { ...move, flags: [...(move.flags ?? []), FLAG.TEMPORARY],
    numbers: [NUMBER.INCREASE, NUMBER.DISCOUNT, NUMBER.MIN_COST, ...(move.numbers ?? [])] },
  [EFFECT.EXILE]: { flags: [FLAG.TEMPORARY], filter: true },
  [EFFECT.DISCOVER_CARD]: { filter: true },
  [EFFECT.TRANSFORM_ZONE_CARDS]: { filter: true },
  [EFFECT.SACRIFICE_UNIT]: { filter: true },
  [EFFECT.BUFF]: { filter: true },
}
