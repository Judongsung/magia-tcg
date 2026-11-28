export const FACTION = {
  EMPIRE: 'empire',
  TOWER: 'tower',
  CULT: 'cult',
  PRINCIPIA: 'principia',
  NEUTRAL: 'neutral',
  SYSTEM: 'system',
} as const

export const FACTION_ORDER: readonly string[] = [FACTION.EMPIRE, FACTION.TOWER, FACTION.CULT, FACTION.PRINCIPIA, FACTION.NEUTRAL]
