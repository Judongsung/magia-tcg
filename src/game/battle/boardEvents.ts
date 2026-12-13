import { BATTLE_HOOK, BOARD_EVENTS, TURN_EVENTS } from '../../constants/battle/hooks.ts'
import { TRIGGER } from '../../constants/cards/effects.ts'
import { CARD_TYPES } from '../../constants/cards/definition.ts'
import type { CardDefinition } from '../cards/definition.ts'

export function boardEventsFor(type: CardDefinition['type']) {
  if (type === CARD_TYPES.UNIT) return BOARD_EVENTS
  if (type === CARD_TYPES.EQUIPMENT) return TURN_EVENTS

  return []
}

// Older workshop cards stored the spell filter in the trigger name.
export function boardEventFor(trigger?: string) {
  return trigger === TRIGGER.FRIENDLY_SPELL_PLAYED ? BATTLE_HOOK.CARD_PLAYED : trigger
}

export function isBoardEvent(value?: string): boolean {
  const normalized = boardEventFor(value)

  return BOARD_EVENTS.some(event => event === normalized)
}
