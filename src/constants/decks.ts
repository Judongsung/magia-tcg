import { GAME_STORAGE_PREFIX } from './storage.ts'

export const DECK_SELECTION_KEY = {
  FREE_BATTLE: `${GAME_STORAGE_PREFIX}free-battle.deck-selection`,
  CHALLENGE: `${GAME_STORAGE_PREFIX}challenge.deck-selection`,
} as const

export const DECK_FIELD = {
  MODE: 'mode',
  USER_NAME: 'userName',
} as const

export const PRESET_DECK_ID = {
  EMPIRE: 'deck-empire',
  TOWER: 'deck-tower',
  SUWUME: 'deck-suwume',
  PRINCIPIA_AUTOMATA: 'deck-principia-automata',
  HELLFIRE_ABRAHAM: 'hellfire-abraham',
} as const

export const DECK_DIFFICULTY = {
  EASY: 'easy',
  NORMAL: 'normal',
  HARD: 'hard',
  HELLFIRE: 'hellfire',
} as const

export const DECK_MODE = { STANDARD: 'standard', ADVENTURE: 'adventure', OPPONENT: 'opponent', CHALLENGE: 'challenge' } as const

export type DeckDifficulty = (typeof DECK_DIFFICULTY)[keyof typeof DECK_DIFFICULTY]

export function isDeckDifficulty(value: unknown): value is DeckDifficulty {
  return Object.values<unknown>(DECK_DIFFICULTY).includes(value)
}

export const DECK_ISSUES = {
  SIZE: 'size',
  COPIES: 'copies',
  UNIQUE: 'unique',
  LEAD: 'lead',
  PROJECT: 'project',
  INELIGIBLE: 'ineligible',
  INVALID: 'invalid',
} as const

export const DECK_LIMITS = {
  [DECK_ISSUES.SIZE]: 30,
  [DECK_ISSUES.COPIES]: 2,
  [DECK_ISSUES.UNIQUE]: 1,
  [DECK_ISSUES.LEAD]: 3,
  [DECK_ISSUES.PROJECT]: 1,
} as const
