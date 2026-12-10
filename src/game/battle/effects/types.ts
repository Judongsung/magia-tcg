import type { CardEffect } from '../../cards/definition.ts'
import type { BattleCard, BattleState, CaptureBattleCheckpoint, EffectResult, EffectSelections, EffectTrigger, PlayerIndex, ResolutionStep, SacrificeRequest, TriggerContext } from '../types.ts'

export interface EffectContext {
  trigger?: EffectTrigger
  historyIndex?: number
  results: readonly (Readonly<EffectResult> | undefined)[]
  result: EffectResult
  resultIndex: number
  state: BattleState
  owner: PlayerIndex
  source: BattleCard
  effect: CardEffect
  choices: EffectSelections
  path: string
  targetIds?: (number | string)[]
  secondaryIds?: (number | string)[]
  context?: TriggerContext
  capture?: CaptureBattleCheckpoint
}

export interface EffectHandler {
  refreshAuras?: boolean
  canPlay?(state: BattleState, owner: PlayerIndex, effect: CardEffect): boolean
  apply(context: EffectContext, playAutomaticSpell: (state: BattleState, owner: PlayerIndex, instanceId: number) => void):
    void | ResolutionStep[] | { effects: CardEffect[]; path: string; context?: TriggerContext; selectTargets?: boolean; resume?: boolean; sacrifice?: SacrificeRequest }
}
