import type { HeroDefinition } from '../heroes/definition.ts'

export interface DeckDefinition {
  id: string
  faction: string
  heroId: string
  cards: { cardId: string; count: number }[]
  difficulty: 'easy' | 'normal' | 'hard' | 'hellfire'
  official: boolean
  starterRecommended: boolean
  aiOpponent: boolean
  retiredOfficial?: boolean
  systemOpponent?: boolean
  hellfireOpponent?: boolean
  heroPresentation?: Pick<HeroDefinition, 'portraitUrl' | 'portraitCrop'>
}
