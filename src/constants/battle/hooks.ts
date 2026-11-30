import { TRIGGER } from '../cards/effects.ts'

export const BATTLE_HOOK = {
  COST: 'calculateCost',
  HERO_ATTACK_TARGET: 'heroAttackTarget',
  UNIT_ATTACK_TARGET: 'unitAttackTarget',
  HERO_DAMAGE: 'heroDamage',
  DEATH_DESTINATION: 'deathDestination',
  SPELL_PLAYED: TRIGGER.FRIENDLY_SPELL_PLAYED,
  TURN_START: TRIGGER.TURN_START,
  TURN_END: TRIGGER.TURN_END,
} as const

export const BOARD_EVENTS = [BATTLE_HOOK.SPELL_PLAYED, BATTLE_HOOK.TURN_START, BATTLE_HOOK.TURN_END] as const

export function isBoardEvent(value?: string): value is typeof BOARD_EVENTS[number] {
  return BOARD_EVENTS.some(event => event === value)
}
