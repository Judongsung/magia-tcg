export const OPPONENT_DECK_ENDPOINT = '/__dev/opponent-decks'
export const OPPONENT_HTTP = { READ: 'GET', UPDATE: 'PUT', CONTENT_TYPE: 'application/json' } as const

export const OPPONENT_UPDATE = {
  CARDS: 'cards',
  ROLES: 'roles',
} as const

export const OPPONENT_ERROR = {
  INVALID: 'invalid',
  CONFLICT: 'conflict',
  FAILED: 'failed',
} as const
