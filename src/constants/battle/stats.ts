export const STAT = {
  ATTACKS: 'attacksMade',
  TURN_ATTACKS: 'attacksThisTurn',
  HERO_POWERS: 'heroPowerUses',
  UNITS_PLAYED: 'unitsPlayed',
  SUMMONS: 'unitsSummoned',
  KILLS: 'unitsDestroyed',
  TURN_FRIENDLY_DEATHS: 'friendlyDeathsThisTurn',
  SPELLS: 'spellsPlayed',
  TURN_SPELLS: 'spellsThisTurn',
  SPELL_MANA: 'spellManaSpent',
  ASSOCIATION: 'associationCardsPlayed',
  UNIDENTIFIED_PLAYED: 'unidentifiedCardsPlayed',
  EMBERS: 'eternalFlamesCast',
  TURN_EMBERS: 'eternalFlamesThisTurn',
  CLUES: 'clueRecordsUsed',
  TURN_CLUES: 'clueRecordsThisTurn',
  HERO_HEALING: 'heroHealingDone',
  HERO_DAMAGE_TAKEN: 'heroDamageTaken',
  HERO_SELF_DAMAGE_TAKEN: 'heroSelfDamageTaken',
  HERO_MISSING_HEALTH: 'heroMissingHealth',
  ENEMY_DAMAGE_DEALT: 'enemyDamageDealt',
  REPAIRS: 'repairsPerformed',
  LINKS: 'linksCreated',
  TECHNOLOGY: 'technologyProgressGained',
  ARMOR_RESERVE: 'heavyMachineArmorReserve',
  POISON: 'poisonApplied',
  EXILES: 'cardsExiledByPlayer',
  DISCARDS: 'cardsDiscarded',
} as const

export const TURN_STATS = [STAT.TURN_ATTACKS, STAT.TURN_SPELLS, STAT.TURN_EMBERS, STAT.TURN_CLUES]

export const PROJECT_PROGRESS_METRIC = 'project'

export const UNIQUE_SUMMONS_STAT = 'engineerHeartFormation'
