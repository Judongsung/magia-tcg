import type { DeckDefinition, UserDeck } from './definition.ts'
import type { HeroDefinition } from '../heroes/definition.ts'

export function isUserDeck(deck: DeckDefinition): deck is UserDeck {
  return 'userName' in deck && typeof deck.userName === 'string'
}

export function createUserDeck(
  hero: HeroDefinition, userName: string, id: string = crypto.randomUUID(), createdAt: number | null = Date.now(),
): UserDeck {
  return {
    id, heroId: hero.id, faction: hero.faction, userName, createdAt, cards: [],
    official: false, starterRecommended: false, aiOpponent: true, difficulty: 'normal',
  }
}
