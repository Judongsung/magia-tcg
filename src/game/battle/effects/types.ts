import type { CardEffect } from '../../cards/definition.ts'
import type { BattleCard, BattleState, EffectSelections, PlannedUnit, PlayerIndex } from '../types.ts'

export interface EffectContext {
  state: BattleState
  owner: PlayerIndex
  source: BattleCard
  effect: CardEffect
  choices: EffectSelections
  path: string
  plannedUnits?: PlannedUnit[]
}

type ExpandChoices = (effects: CardEffect[], choices: EffectSelections, path: string) => EffectSelections[]

export interface EffectHandler {
  onDeath?: boolean
  supports(effect: CardEffect, supportsChild: (child: CardEffect) => boolean, supportsUnit: (cardId: string) => boolean): boolean
  canPlay?(state: BattleState, owner: PlayerIndex, effect: CardEffect): boolean
  planChoices?(effect: CardEffect, choices: EffectSelections, path: string, expand: ExpandChoices): EffectSelections[]
  apply(context: EffectContext): void | { effects: CardEffect[]; path: string }
}
