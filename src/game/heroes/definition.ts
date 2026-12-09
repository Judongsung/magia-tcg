import type { AURA_TYPE, EFFECT_TARGET } from '../../constants/cards/effects.ts'
import type { CardCondition, CardDefinition, CardEffect, CardFilter } from '../cards/definition.ts'

export interface HeroPowerDefinition {
  passive?: Pick<CardDefinition, 'effects' | 'costModifiers' | 'valueModifiers'> & {
    auras?: { type: typeof AURA_TYPE.GRANT_TAG; target: typeof EFFECT_TARGET.FRIENDLY_UNITS; tag: string; filter?: CardFilter; conditions?: CardCondition[]; includeImmune?: boolean }[]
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
