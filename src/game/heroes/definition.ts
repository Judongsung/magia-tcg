import type { CardCondition, CardDefinition, CardEffect } from '../cards/definition.ts'

export interface HeroPowerDefinition {
  passive?: Pick<CardDefinition, 'effects' | 'costModifiers' | 'valueModifiers'> & {
    preventHeroAttackWhile?: CardCondition[]
    preventFirstDamageEachEnemyTurn?: boolean
  }
  cost: number
  effects: CardEffect[]
  conditions?: CardCondition[]
}

export interface HeroDefinition {
  id: string
  faction: string
  opponentOnly?: boolean
  maxHealth: number
  power: HeroPowerDefinition
  portraitUrl?: string
  portraitCrop?: CardDefinition['artCrop']
}
