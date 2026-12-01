import type { DeckDefinition } from '../../src/game/decks/definition.ts'
import type { PlayerIndex } from '../../src/game/battle/types.ts'
import { targetSlot } from './seating.ts'

export const SUITE_DECKS = ['deck-empire', 'hellfire-engineer-heart', 'hellfire-hanna', 'hellfire-joshua']

export function* pairedGames(target: DeckDefinition, opponents: DeckDefinition[], seeds: readonly number[]) {
  for (const opponent of opponents) {
    const owner = targetSlot(target, opponent)
    const pair = owner === 0 ? [target, opponent] as const : [opponent, target] as const
    const starters: PlayerIndex[] = [owner, owner === 0 ? 1 : 0]

    for (const seed of seeds) {
      for (const startingPlayer of starters) yield { opponent, owner, pair, seed, startingPlayer }
    }
  }
}
