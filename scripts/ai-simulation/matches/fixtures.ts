import type { DeckDefinition } from '../../../src/game/decks/definition.ts'
import { PLAYER_INDICES } from '../../../src/constants/battle/rules.ts'

export const SUITE_DECKS = ['deck-empire', 'hellfire-engineer-heart', 'hellfire-hanna', 'hellfire-joshua']

export function* pairedGames(target: DeckDefinition, opponents: DeckDefinition[], seeds: readonly number[]) {
  for (const opponent of opponents) {
    for (const owner of PLAYER_INDICES) {
      const pair = owner === 0 ? [target, opponent] as const : [opponent, target] as const

      for (const seed of seeds) {
        for (const startingPlayer of PLAYER_INDICES) yield { opponent, owner, pair, seed, startingPlayer }
      }
    }
  }
}
