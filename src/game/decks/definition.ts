import type { DECK_ISSUES } from '../../constants/decks.ts'
import type { HeroDefinition } from '../heroes/definition.ts'

export type DeckIssue = (typeof DECK_ISSUES)[keyof typeof DECK_ISSUES]
export type CardCountChange = 1 | -1

export interface DeckCardEntry {
  cardId: string
  count: number
}

export interface DeckDefinition {
  id: string
  faction: string
  heroId: string
  cards: DeckCardEntry[]
  difficulty: 'easy' | 'normal' | 'hard' | 'hellfire'
  official: boolean
  starterRecommended: boolean
  aiOpponent: boolean
  retiredOfficial?: boolean
  systemOpponent?: boolean
  hellfireOpponent?: boolean
  heroPresentation?: Pick<HeroDefinition, 'portraitUrl' | 'portraitCrop'>
}

export interface AdventureDeck extends Pick<DeckDefinition, 'id' | 'heroId' | 'faction' | 'cards' | 'heroPresentation'> {
  mode: 'adventure'
  maxHealth?: number
  openingHandBonus?: number
}

export type BattleDeck = DeckDefinition | AdventureDeck
export type BattleDecks = readonly [BattleDeck, BattleDeck]

export function battleHeroHealth(hero: HeroDefinition, deck?: BattleDeck) {
  return deck && 'mode' in deck ? deck.maxHealth ?? hero.maxHealth : hero.maxHealth
}

export interface UserDeck extends DeckDefinition {
  userName: string
  createdAt: number | null
}
