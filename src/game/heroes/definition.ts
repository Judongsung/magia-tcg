import type { CardDefinition } from '../cards/definition.ts'

export interface HeroDefinition {
  id: string
  faction: string
  maxHealth: number
  power: {
    cost: number
    effects: CardDefinition['effects']
    conditions?: CardDefinition['conditions']
  }
  portraitUrl?: string
  portraitCrop?: CardDefinition['artCrop']
}
