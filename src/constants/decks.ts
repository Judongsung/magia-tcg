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
