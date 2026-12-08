import type { CardEffect } from '../../cards/definition.ts'
import type { BattleCard, BattleState, EffectSelections, PlayerIndex, SacrificeRequest, TriggerContext } from '../types.ts'

export interface EffectContext {
  state: BattleState
  owner: PlayerIndex
  source: BattleCard
  effect: CardEffect
  choices: EffectSelections
  path: string
  targetIds?: (number | string)[]
  secondaryIds?: (number | string)[]
  context?: TriggerContext
}

export interface EffectHandler {
  refreshAuras?: boolean
  canPlay?(state: BattleState, owner: PlayerIndex, effect: CardEffect): boolean
  apply(context: EffectContext, playAutomaticSpell: (state: BattleState, owner: PlayerIndex, instanceId: number) => void):
    void | { effects: CardEffect[]; path: string; context?: TriggerContext; selectTargets?: boolean; sacrifice?: SacrificeRequest }
}
