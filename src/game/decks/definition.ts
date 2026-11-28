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

export type BattleDecks = readonly [DeckDefinition, DeckDefinition]

export interface UserDeck extends DeckDefinition {
  userName: string
  createdAt: number | null
}
