import { EFFECT, EFFECT_TARGET } from '../../../constants/cards/effects.ts'

const FLAG = {
  SHUFFLE: 'shuffle', RECOVER: 'allowExileRecovery', REPLACE: 'replaceIfBoardFull',
  BYPASS: 'bypassAdmission', EQUIPPED: 'onlyIfEquipped', TEMPORARY: 'temporaryExile',
  COMBINE_SEARCH_ZONES: 'combineSearchZones', AUTO_PLACE: 'autoPlace',
  GAIN_SACRIFICED_STATS: 'gainSacrificedStats',
} as const
const NUMBER = {
  INCREASE: 'costIncrease',
  DISCOUNT: 'costReduction', MIN_COST: 'minimumCost', DRAW: 'drawOnSuccess',
  FALLBACK: 'fallbackDraw', NEXT_DISCOUNT: 'nextUseCostReduction', NEXT_MIN: 'nextUseMinimumCost',
} as const

interface Modifiers {
  flags?: (typeof FLAG[keyof typeof FLAG])[]
  numbers?: (typeof NUMBER[keyof typeof NUMBER])[]
  filter?: boolean
}

const create: Modifiers = { flags: [FLAG.SHUFFLE], numbers: [NUMBER.DISCOUNT, NUMBER.MIN_COST] }
const move: Modifiers = { flags: [FLAG.RECOVER, FLAG.REPLACE, FLAG.AUTO_PLACE], numbers: [NUMBER.NEXT_DISCOUNT, NUMBER.NEXT_MIN], filter: true }
export const EFFECT_MODIFIERS: Record<string, Modifiers> = {
  [EFFECT.DAMAGE]: {},
  [EFFECT.SUMMON_TO_DESIGNATED_SLOTS]: { filter: true },
  [EFFECT.REVIVE_TO_DESIGNATED_SLOTS]: { filter: true },
  [EFFECT.READY_ATTACKED_UNITS]: { filter: true },
  [EFFECT.CREATE_CARD]: { flags: [FLAG.SHUFFLE] },
  [EFFECT.CREATE_ADJUSTED_CARD]: { ...create, numbers: [NUMBER.INCREASE, NUMBER.DISCOUNT, NUMBER.MIN_COST] },
  [EFFECT.CREATE_RANDOM_CARD]: { ...create, filter: true },
  [EFFECT.CREATE_CARD_IF_TARGET_SURVIVES]: create,
  [EFFECT.SUMMON]: { flags: [FLAG.BYPASS] },
  [EFFECT.REPAIR]: { numbers: [NUMBER.DRAW], filter: true },
  [EFFECT.GRANT_TAG]: { flags: [FLAG.EQUIPPED], filter: true },
  [EFFECT.SEARCH_CARD]: { flags: [...(move.flags ?? []), FLAG.COMBINE_SEARCH_ZONES], numbers: [NUMBER.FALLBACK, NUMBER.DISCOUNT, NUMBER.MIN_COST], filter: true },
  [EFFECT.MOVE_CARD]: { ...move, numbers: [NUMBER.INCREASE, NUMBER.DISCOUNT, NUMBER.MIN_COST, ...(move.numbers ?? [])] },
  [EFFECT.EXILE]: { flags: [FLAG.TEMPORARY], filter: true },
  [EFFECT.DISCOVER_CARD]: { filter: true },
  [EFFECT.TRANSFORM_ZONE_CARDS]: { filter: true },
  [EFFECT.SACRIFICE_UNIT]: { flags: [FLAG.GAIN_SACRIFICED_STATS], filter: true },
  [EFFECT.BUFF]: { filter: true },
}

const CARD_FILTER_EFFECTS = new Set<string>([
  EFFECT.REPEAT,
  EFFECT.SEARCH_CARD, EFFECT.CREATE_RANDOM_CARD, EFFECT.DISCOVER_CARD, EFFECT.TRANSFORM_ZONE_CARDS,
  EFFECT.SUMMON_TO_DESIGNATED_SLOTS, EFFECT.REVIVE_TO_DESIGNATED_SLOTS,
])
const CARD_FILTER_TARGETS = new Set<string>([
  EFFECT_TARGET.DECK_UNITS, EFFECT_TARGET.HAND_UNITS, EFFECT_TARGET.RANDOM_HAND_UNIT,
  EFFECT_TARGET.GRAVEYARD_UNIT, EFFECT_TARGET.RANDOM_GRAVEYARD_CARD, EFFECT_TARGET.EXILED_CARD,
])

export function usesCardFilter(type: string, target?: string) {
  return CARD_FILTER_EFFECTS.has(type) || CARD_FILTER_TARGETS.has(target ?? '')
}
