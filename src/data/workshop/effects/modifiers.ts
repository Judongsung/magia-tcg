import { EFFECT } from '../../../constants/cards/effects.ts'

const FLAG = {
  INCLUDE_IMMUNE: 'includeImmune', SHUFFLE: 'shuffle', RECOVER: 'allowExileRecovery', REPLACE: 'replaceIfBoardFull',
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
  [EFFECT.DAMAGE]: { flags: [FLAG.INCLUDE_IMMUNE] },
  [EFFECT.SUMMON_TO_DESIGNATED_SLOTS]: { filter: true },
  [EFFECT.REVIVE_TO_DESIGNATED_SLOTS]: { filter: true },
  [EFFECT.READY_ATTACKED_UNITS]: { flags: [FLAG.INCLUDE_IMMUNE], filter: true },
  [EFFECT.CREATE_CARD]: { flags: [FLAG.SHUFFLE] },
  [EFFECT.CREATE_ADJUSTED_CARD]: { ...create, numbers: [NUMBER.INCREASE, NUMBER.DISCOUNT, NUMBER.MIN_COST] },
  [EFFECT.CREATE_RANDOM_CARD]: { ...create, filter: true },
  [EFFECT.CREATE_CARD_IF_TARGET_SURVIVES]: create,
  [EFFECT.SUMMON]: { flags: [FLAG.BYPASS] },
  [EFFECT.REPAIR]: { numbers: [NUMBER.DRAW], filter: true },
  [EFFECT.GRANT_TAG]: { flags: [FLAG.EQUIPPED, FLAG.INCLUDE_IMMUNE], filter: true },
  [EFFECT.SEARCH_CARD]: { flags: [...(move.flags ?? []), FLAG.COMBINE_SEARCH_ZONES], numbers: [NUMBER.FALLBACK, NUMBER.DISCOUNT, NUMBER.MIN_COST], filter: true },
  [EFFECT.MOVE_CARD]: { ...move, numbers: [NUMBER.INCREASE, ...(move.numbers ?? [])] },
  [EFFECT.EXILE]: { flags: [FLAG.TEMPORARY], filter: true },
  [EFFECT.DISCOVER_CARD]: { filter: true },
  [EFFECT.TRANSFORM_ZONE_CARDS]: { filter: true },
  [EFFECT.SACRIFICE_UNIT]: { flags: [FLAG.GAIN_SACRIFICED_STATS], filter: true },
  [EFFECT.BUFF]: { flags: [FLAG.INCLUDE_IMMUNE], filter: true },
}
