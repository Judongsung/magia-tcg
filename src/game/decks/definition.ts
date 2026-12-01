import { DECK_MODE, DECK_DIFFICULTY, DECK_FIELD } from '../../constants/decks.ts'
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
  strategyId?: string
  faction: string
  heroId: string
  cards: DeckCardEntry[]
  difficulty: (typeof DECK_DIFFICULTY)[keyof typeof DECK_DIFFICULTY]
  official: boolean
  starterRecommended: boolean
  aiOpponent: boolean
  retiredOfficial?: boolean
  systemOpponent?: boolean
  hellfireOpponent?: boolean
  heroPresentation?: Pick<HeroDefinition, 'portraitUrl' | 'portraitCrop'>
}

export type OpponentDeckSource = Pick<DeckDefinition,
  'id' | 'heroId' | 'faction' | 'cards' | 'heroPresentation' | 'strategyId' | 'systemOpponent'>

export interface AdventureDeck extends OpponentDeckSource {
  mode: typeof DECK_MODE.ADVENTURE
  maxHealth?: number
  openingHandBonus?: number
}

export type BattleDeck = DeckDefinition | AdventureDeck
export type BattleDecks = readonly [BattleDeck, BattleDeck]

export function battleHeroHealth(hero: HeroDefinition, deck?: BattleDeck) {
  return deck && DECK_FIELD.MODE in deck ? deck.maxHealth ?? hero.maxHealth : hero.maxHealth
}

export interface UserDeck extends DeckDefinition {
  userName: string
  createdAt: number | null
}
