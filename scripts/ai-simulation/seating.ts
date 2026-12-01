import type { PlayerIndex } from '../../src/game/battle/types.ts'
import type { DeckDefinition } from '../../src/game/decks/definition.ts'

export const FIRST = { BOTH: 'both', TARGET: 'target', OPPONENT: 'opponent' } as const

// Preserve the NPC seating convention used in docs/balance.
const HELLFIRE_SEAT_ORDER = ['hellfire-hanna', 'hellfire-engineer-heart', 'hellfire-abraham', 'hellfire-joshua']

export function targetSlot(target: DeckDefinition, opponent: DeckDefinition): PlayerIndex {
  if (!target.hellfireOpponent) return opponent.hellfireOpponent ? 0 : 1
  if (!opponent.hellfireOpponent) return 1

  const rank = (deck: DeckDefinition) => HELLFIRE_SEAT_ORDER.includes(deck.id) ? HELLFIRE_SEAT_ORDER.indexOf(deck.id) : Infinity
  const difference = rank(target) - rank(opponent)

  return (difference || target.id.localeCompare(opponent.id)) < 0 ? 0 : 1
}
