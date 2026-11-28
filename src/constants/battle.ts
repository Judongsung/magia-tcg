export const BATTLE_RULES = {
  boardSlots: 6,
  equipmentLimit: 1,
  linkLimit: 2,
  eventLimit: 500,
  firstHand: 3,
  secondHand: 4,
  handLimit: 10,
  manaLimit: 10,
  manaGrowth: 1,
  fatigueGrowth: 1,
  turnLimit: 240,
} as const

export const MANA_TOKEN_ID = 'system-second-mana'
export const HERO_TARGET = 'hero'

export const BATTLE_END_REASON = {
  HERO_DEFEATED: 'hero-defeated',
  SIMULTANEOUS_DEFEAT: 'simultaneous-defeat',
  FATIGUE: 'fatigue',
  GEHENNA: 'gehenna-victory',
  SURRENDER: 'surrender',
  TURN_LIMIT: 'turn-limit',
} as const

export const COMBAT_TAGS = {
  IMMUNE: 'immune',
  CHARGE: 'charge',
  RUSH: 'rush',
  TAUNT: 'taunt',
  STEALTH: 'stealth',
  SHIELD: 'shield',
  LIFESTEAL: 'lifesteal',
} as const

export const BATTLE_PHASE = {
  MULLIGAN: 'mulligan',
  PLAYING: 'playing',
  FINISHED: 'finished',
} as const

export const BATTLE_ACTION = {
  MULLIGAN: 'mulligan',
  SUMMON: 'summon',
  PLACE_SUMMON: 'place-summon',
  SELECT_EFFECT: 'select-effect',
  EQUIP: 'equip',
  PROJECT: 'start-project',
  POWER: 'hero-power',
  CAST: 'cast',
  MANA_TOKEN: 'mana-token',
  ATTACK: 'attack',
  END_TURN: 'end-turn',
  SURRENDER: 'surrender',
} as const
