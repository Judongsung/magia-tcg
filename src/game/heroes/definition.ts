import type { CardCondition, CardDefinition, CardEffect } from '../cards/definition.ts'

export interface HeroPowerDefinition {
  passive?: Pick<CardDefinition, 'effects' | 'costModifiers'>
  cost: number
  effects: CardEffect[]
  conditions?: CardCondition[]
}

export interface HeroDefinition {
  id: string
  faction: string
  maxHealth: number
  power: HeroPowerDefinition
  portraitUrl?: string
  portraitCrop?: CardDefinition['artCrop']
}
