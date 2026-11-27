import type { CardDefinition } from '../cards/definition.ts'

export interface HeroDefinition {
  id: string
  name: string
  faction: string
  maxHealth: number
  power: {
    name: string
    cost: number
    text: string
    effects: CardDefinition['effects']
    conditions?: CardDefinition['conditions']
  }
  portraitUrl?: string
  portraitCrop?: CardDefinition['artCrop']
  dialogues: string[]
}
