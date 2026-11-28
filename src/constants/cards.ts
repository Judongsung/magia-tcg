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

// Groups referenced by card effects or battle rules that players may need to identify.
export const CARD_RULE_GROUPS = [
  'association', 'automaton', 'bloodline', 'engineer-heart', 'forbidden-magic', 'keystone', 'machine', 'martial',
] as const
