import { CARD_TAG } from '../cards/definition.ts'

export const CHALLENGE_MODE = 'challenge'

export const BATTLE_FIELD = {
  INSTANCE_ID: 'instanceId',
  ATTACKER_ID: 'attackerId',
  CARD_ID: 'cardId',
  CHOICES: 'choices',
  REPLACE: 'replace',
  SLOT: 'slot',
  SOURCE: 'source',
  AMOUNT: 'amount',
} as const

export const BATTLE_RULES = {
  HERO_HEALTH: 30,
  BOARD_SLOTS: 6,
  EQUIPMENT_LIMIT: 1,
  LINK_LIMIT: 2,
  EVENT_LIMIT: 500,
  REPEAT_LIMIT: 50,
  FIRST_HAND: 3,
  SECOND_HAND: 4,
  DRAWS_PER_TURN: 1,
  HAND_LIMIT: 10,
  MANA_LIMIT: 10,
  MANA_GROWTH: 1,
  FATIGUE_GROWTH: 1,
  TURN_LIMIT: 240,
} as const

export const MANA_TOKEN_ID = 'system-second-mana'
export const HERO_TARGET = 'hero'
export const PLAYER_INDEX = { PLAYER: 0, OPPONENT: 1 } as const
export const PLAYER_INDICES = [PLAYER_INDEX.PLAYER, PLAYER_INDEX.OPPONENT] as const

export const BATTLE_END_REASON = {
  HERO_DEFEATED: 'hero-defeated',
  SIMULTANEOUS_DEFEAT: 'simultaneous-defeat',
  FATIGUE: 'fatigue',
  GEHENNA: 'gehenna-victory',
  CARD_EFFECT: 'card-effect-victory',
  VICTORY_SPELL: 'victory-spell',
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
  INSCRUTABLE: 'inscrutable',
  OVERWHELM: 'overwhelm',
  CLEAVE: 'cleave',
} as const

export const GRANTABLE_TAGS: readonly string[] = [...Object.values(COMBAT_TAGS), CARD_TAG.EXILE_ON_DEATH, CARD_TAG.UNIDENTIFIED]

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
