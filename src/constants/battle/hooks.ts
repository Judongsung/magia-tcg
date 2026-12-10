import { TRIGGER } from '../cards/effects.ts'

export const BATTLE_HOOK = {
  VALUE: 'calculateValue',
  COST: 'calculateCost',
  HERO_ATTACK_TARGET: 'heroAttackTarget',
  HERO_DAMAGE: 'heroDamage',
  DEATH_DESTINATION: 'deathDestination',
  CARD_PLAYED: TRIGGER.FRIENDLY_CARD_PLAYED,
  FRIENDLY_UNIT_ATTACK: TRIGGER.FRIENDLY_UNIT_ATTACK,
  FRIENDLY_UNIT_DEATH: TRIGGER.FRIENDLY_UNIT_DEATH,
  TURN_START: TRIGGER.TURN_START,
  TURN_END: TRIGGER.TURN_END,
} as const

export const BOARD_EVENTS = [BATTLE_HOOK.CARD_PLAYED, BATTLE_HOOK.TURN_START, BATTLE_HOOK.TURN_END, BATTLE_HOOK.FRIENDLY_UNIT_DEATH, BATTLE_HOOK.FRIENDLY_UNIT_ATTACK] as const
export const LIVE_SOURCE_TRIGGERS = [TRIGGER.TURN_START, TRIGGER.TURN_END, TRIGGER.ATTACKING, TRIGGER.ATTACK_TARGETED] as const

// Older workshop cards stored the spell filter in the trigger name.
export function boardEventFor(trigger?: string) {
  return trigger === TRIGGER.FRIENDLY_SPELL_PLAYED ? BATTLE_HOOK.CARD_PLAYED : trigger
}

export function isBoardEvent(value?: string): value is typeof BOARD_EVENTS[number] {
  return BOARD_EVENTS.some(event => event === boardEventFor(value))
}
