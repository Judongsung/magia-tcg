import { AURA_TYPE, EFFECT, EFFECT_TARGET } from './cards/effects.ts'
import { INLINE_ART_MIME_TYPE, PNG_MIME_TYPE } from './assets.ts'

export const WORKSHOP_EDITOR = { CARD: 'createCard', HERO: 'createHero' } as const
export type WorkshopEditor = typeof WORKSHOP_EDITOR[keyof typeof WORKSHOP_EDITOR]

export const ABILITY_KIND = { TRIGGERED: 'triggered', CONTINUOUS: 'continuous', REPLACEMENT: 'replacement', AURA: 'aura', POSITION: 'positionBonus' } as const
export const CONTINUOUS_EFFECT = { VALUE_MODIFIER: EFFECT.ADD_VALUE_MODIFIER, COST_INCREASE: 'costIncrease', COST_DECREASE: 'costDecrease' } as const
export type ContinuousEffect = typeof CONTINUOUS_EFFECT[keyof typeof CONTINUOUS_EFFECT]
export const WORKSHOP_AURA_TYPES: readonly string[] = [AURA_TYPE.GRANT_TAG, AURA_TYPE.STAT, AURA_TYPE.DAMAGE_REDUCTION]
export const WORKSHOP_AURA_TARGETS: readonly string[] = [EFFECT_TARGET.SELF, EFFECT_TARGET.OTHER_FRIENDLY_UNITS,
  EFFECT_TARGET.FRIENDLY_UNITS, EFFECT_TARGET.LEFT_FRIENDLY_UNIT, EFFECT_TARGET.RIGHT_FRIENDLY_UNIT,
  EFFECT_TARGET.ADJACENT_ALLIES, EFFECT_TARGET.ALLIES_IN_FORMATION]
export const WORKSHOP_ABILITY_FIELD = { RULE: 'rule', EFFECT: 'effect' } as const
export const CONTINUOUS_EFFECT_IDS = Object.values(CONTINUOUS_EFFECT)
export const MIN_CONTINUOUS_AMOUNT = 1
export const OPTION_NUMBER_PLACEHOLDER = '{n}'

export const CARD_DRAFT_LIMITS = { MIN_COST: 0, MIN_ATTACK: 0, MIN_HEALTH: 1 } as const
export const MAX_EFFECT_CARD_COUNT = 100
export const CARD_ART_ENCODING = { MAX_EDGE: 1280, QUALITY: .82 } as const
export const CARD_ART_FILE_TYPES = [PNG_MIME_TYPE, 'image/jpeg', INLINE_ART_MIME_TYPE] as const
