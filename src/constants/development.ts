import { FACTION } from './factions.ts'

export const OPPONENT_DECK_ENDPOINT = '/__dev/opponent-decks'
export const ADVENTURE_STARTING_DECK_ENDPOINT = '/__dev/adventure-starting-decks'
export const DEVELOPMENT_CATALOG_ENDPOINT = '/__dev/catalog'
export const HUMAN_BATTLE_ENDPOINT = '/__dev/human-battles'
export const HUMAN_BATTLE_VERSION = 1
export const DEVELOPMENT_HTTP = { READ: 'GET', UPDATE: 'PUT', CONTENT_TYPE: 'application/json' } as const

export const OPPONENT_UPDATE = {
  CREATE: 'create',
  CARDS: 'cards',
  CHALLENGE: 'challenge',
  ROLES: 'roles',
} as const
export const OPPONENT_DECK_ID_PREFIX = 'npc-'

export const DEVELOPMENT_ERROR = {
  INVALID: 'invalid',
  CONFLICT: 'conflict',
  DUPLICATE_ID: 'duplicateId',
  FAILED: 'failed',
} as const

export const DEVELOPMENT_UPDATE = { CARD: 'card', HERO: 'hero', BACKUP: 'backup' } as const
export const DEVELOPMENT_HISTORY = {
  MENU: 'developmentMenu', EDITOR: 'developmentEditor', ENTRY: 'developmentEntry', OPPONENT_DECK: 'developmentOpponentDeck',
  STARTING_DECK: 'developmentStartingDeck', OPPONENT_GROUP: 'developmentOpponentGroup',
} as const

export const OFFICIAL_HERO_ID_PREFIX = 'hero-'
export const OFFICIAL_CARD_ID_PREFIX: Readonly<Record<string, string>> = {
  [FACTION.EMPIRE]: 'emp-',
  [FACTION.TOWER]: 'tower-',
  [FACTION.CULT]: 'cult-',
  [FACTION.PRINCIPIA]: 'principia-',
  [FACTION.NEUTRAL]: 'neutral-',
  [FACTION.SYSTEM]: 'system-',
  [FACTION.NPC]: 'npc-',
}
