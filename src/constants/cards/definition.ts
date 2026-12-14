export const HIDDEN_CARD_STAT = '?'

export const CARD_VARIANT = {
  DETAILED: 'detailed',
  COMPACT: 'compact',
} as const

export const CARD_TYPES = {
  UNIT: 'unit',
  SPELL: 'spell',
  EQUIPMENT: 'equipment',
  PROJECT: 'project',
} as const

export const DECK_CARD_TAGS = {
  LEAD: 'lead',
  UNIQUE: 'unique',
} as const

export const CARD_TYPE_ORDER = {
  [CARD_TYPES.PROJECT]: 0,
  [CARD_TYPES.SPELL]: 1,
  [CARD_TYPES.EQUIPMENT]: 2,
  [CARD_TYPES.UNIT]: 3,
} as const

export const CARD_TAG = {
  IRON_MOUNTAIN: 'ironMountain',
  UNIDENTIFIED: 'unidentified',
  EXILE_ON_DEATH: 'exileOnDeath',
  ASSOCIATION: 'association',
  MACHINE: 'machine',
  ENGINEER_HEART: 'engineer-heart',
  UNDYING_EMBER: 'undying-ember',
  FORBIDDEN_MAGIC: 'forbidden-magic',
  ROYAL_GUARD: 'royal-guard',
  SEARCH: 'search',
} as const

// Groups referenced by card effects or battle rules that players may need to identify.
export const CARD_RULE_GROUPS = [
  CARD_TAG.ASSOCIATION, 'automaton', 'bloodline', CARD_TAG.ENGINEER_HEART, CARD_TAG.FORBIDDEN_MAGIC, 'keystone', CARD_TAG.MACHINE, 'martial',
  CARD_TAG.ROYAL_GUARD,
] as const
