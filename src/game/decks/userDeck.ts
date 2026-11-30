import { DECK_DIFFICULTY, DECK_FIELD } from '../../constants/decks.ts'
import type { DeckDefinition, UserDeck } from './definition.ts'
import type { HeroDefinition } from '../heroes/definition.ts'

export function isUserDeck(deck: DeckDefinition): deck is UserDeck {
  return DECK_FIELD.USER_NAME in deck && typeof deck.userName === 'string'
}

export function createUserDeck(
  hero: Pick<HeroDefinition, 'id' | 'faction' | 'opponentOnly'>, userName: string, id: string = crypto.randomUUID(), createdAt: number | null = Date.now(),
): UserDeck {
  if (hero.opponentOnly) throw new Error(`Opponent-only hero: ${hero.id}`)

  return {
    id, heroId: hero.id, faction: hero.faction, userName, createdAt, cards: [],
    official: false, starterRecommended: false, aiOpponent: true, difficulty: DECK_DIFFICULTY.NORMAL,
  }
}
