export const LOG_SUBJECT = {
  CARD: 'card',
  POWER: 'power',
  HERO: 'hero',
} as const

export const RESOLUTION_STEP = {
  TRIGGER: 'trigger',
  TURN: 'turn',
  RAMPAGE_ATTACK: 'rampage-attack',
  COMBAT_DAMAGE: 'combat-damage',
  AFTER_ATTACK: 'after-attack',
  BLAST: 'blast',
  ROLL: 'roll',
  REPEAT: 'repeat',
  REPLACE: 'replace',
  ADVANCE_PROJECT: 'advance-project',
  DEATHS: 'deaths',
  VICTORY_REQUEST: 'victory-request',
  EFFECT: 'effect',
} as const

export const TURN_STEP = {
  EXPIRE_BUFFS: 'expire-buffs',
  BOARD_START: 'start',
  DRAW: 'draw',
  END: 'end',
  POISON: 'poison',
  FORCED: 'forced',
  RETURN: 'return',
} as const

export const BATTLE_EVENT = {
  TURN: 'turn',
  DRAW: 'draw',
  BURN: 'burn',
  SAMPLE: 'sample',
  POISON: 'poison',
  CONNECT: 'connect',
  DISCONNECT: 'disconnect',
  LINK_SPREAD: 'linkSpread',
  EXILE: 'exile',
  PROJECT_PROGRESS: 'projectProgress',
  PROJECT_COMPLETE: 'projectComplete',
  SHIELD: 'shield',
  REPAIR: 'repair',
  PLAY: 'play',
  SUMMON: 'summon',
  DEATH: 'death',
  POWER: 'power',
  UNIT_DAMAGE: 'unitDamage',
  REVEAL: 'reveal',
  ATTACK: 'attack',
  HERO_DAMAGE: 'heroDamage',
  HERO_DAMAGE_PREVENTED: 'heroDamagePrevented',
  FATIGUE: 'fatigue',
  HERO_HEAL: 'heroHeal',
  RESULT: 'result',
} as const
