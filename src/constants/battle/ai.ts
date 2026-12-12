import { CARD_TAG } from '../cards/definition.ts'
import { DECK_DIFFICULTY, type DeckDifficulty } from '../decks.ts'

export const EVALUATION_WEIGHTS = {
  DANGER_PENALTY: 3,
  ENEMY_BOARD: 0.75,
  FACE_DAMAGE: 0.7,
  MANA_VALUE: 0.08,
  FORMATION: 1.5,
  SHIELD: 1.6,
  TAUNT: 1,
  MINION: 1.1,
  PENDING_SUMMON: 2.5,
  PROJECT: 4,
  PROJECT_PROGRESS: 3,
  SYNERGY: 4,
  CARD_POTENTIAL: 0.12,
  DISCOUNT: 0.35,
  MANA_TOKEN_RESERVE: 0.4,
} as const

export type EvaluationWeights = Record<keyof typeof EVALUATION_WEIGHTS, number>

export const SYNERGY_SUPPORT = {
  HAND: { DIRECT: 1, GENERATOR: 0.6 },
  DECK: { DIRECT: 0.3, GENERATOR: 0.2 },
} as const

export const AI_SETTINGS = {
  ...EVALUATION_WEIGHTS,
  ACTION_DELAY_MS: 550,
  MAX_PREVIEWS: 128,
  ORDINARY_PLAY_MIN_PREVIEWS: 1,
  TAUNT_CLEAR_MAX_ATTACKS: 2,
  TAUNT_CLEAR_MAX_PREVIEWS: 24,
  // Hidden opposing cards carry no assumed combos or triggered effects in a preview.
  UNKNOWN_CARD: 'association-apprentice',
  WIN: 100_000,
  PROJECT_PRIORITY_MANA: 1,
  CORE_CARD: 0.35,
  MANA_TOKEN_RESERVE_FADE: 3,
} as const

export const GAMEPLAY_SEARCH_POLICY = { TAUNT_FINISH: 'beam-taunt-finish' } as const
export const DIFFICULTY_PREVIEWS = {
  [DECK_DIFFICULTY.EASY]: 32,
  [DECK_DIFFICULTY.NORMAL]: 64,
  [DECK_DIFFICULTY.HARD]: 96,
  [DECK_DIFFICULTY.HELLFIRE]: AI_SETTINGS.MAX_PREVIEWS,
} as const satisfies Record<DeckDifficulty, number>
export const DEFAULT_SEARCH_POLICY = GAMEPLAY_SEARCH_POLICY.TAUNT_FINISH

export const SEARCH_POLICY = {
  STANDARD: 'standard',
  ATTACK_THREAT: 'standard-attack-threat',
  BEAM: 'beam',
  FOLLOWUPS: 'beam-followups',
  SAMPLING: 'beam-sampling',
  COMBINED: 'beam-combined',
  ...GAMEPLAY_SEARCH_POLICY,
  REPLY: 'beam-reply',
  UNLOCK: 'beam-unlock',
} as const
export type SearchPolicy = typeof SEARCH_POLICY[keyof typeof SEARCH_POLICY]

export const BEAM_SETTINGS = {
  WIDTH: 6, DEPTH: 3, REPLY_FINALISTS: 2, REPLY_PREVIEWS: 12, REPLY_BUDGET_SHARE: 0.25, UNLOCK_VALUE: 1,
  FORCED_REPLY_BUDGET_SHARE: 0.625,
} as const

export const MULLIGAN_SCORE = {
  EARLY_PLAY_MAX_COST: 2,
  EARLY_UNIT_MAX_COST: 3,
  EARLY_UNIT: 1,
  CHEAP_CORE_MAX_COST: 4,
  EXPENSIVE_FINISHER_MIN_COST: 7,
  FALLBACK_PLAY_COST: 3,
  HOST_MAX_COST: 3,
  CURVE: [7, 7, 6.2, 4.2, 0.5, -2.2, -4],
  EXPENSIVE: -6,
  KEEP: 5.5,
  SOFT_KEEP: 2.5,
  CORE: 8,
  CHEAP_CORE: 3.5,
  PROJECT: 4.2,
  COMBO: 2.4,
  MISSING_PARTNER: 1.8,
  DUPLICATE: 6,
  HOST: 2.5,
  MISSING_HOST: 9.5,
  OVER_CURVE: 1.5,
  THRESHOLD: 1,
  ENGINE_TAG: 2.8,
  FINISHER: 1,
  EXPENSIVE_FINISHER: 3.5,
  MISSING_EARLY_PLAY: 1.5,
} as const

export const MULLIGAN_ENGINE_TAGS: readonly string[] = [CARD_TAG.SEARCH, 'progress', 'prototype']
export const MULLIGAN_FINISHER_TAGS: readonly string[] = ['high-value', 'finisher']

export const DEFAULT_AI_STRATEGY = {
  aggression: 0.5,
  control: 0.5,
  engine: 0.5,
  resource: 0.5,
  swarm: 0.4,
  preservation: 0.5,
  mulligan: { keepIds: [], softKeepIds: [], coreIds: [], maxKeepCost: 3 },
}
