import { COMBAT_TAGS } from '../../../constants/battle.ts'
import { EFFECT_SIDE, EFFECT_TARGET } from '../../../constants/effects.ts'
import type { CardEffect } from '../../cards/definition.ts'
import { opponent } from '../setup.ts'
import type { BattleState, BattleUnit, PlayerIndex } from '../types.ts'
import type { EffectContext } from './types.ts'

const SELECTED_TARGETS: ReadonlySet<string> = new Set([
  EFFECT_TARGET.CHOSEN_FRIENDLY_UNIT, EFFECT_TARGET.CHOSEN_ENEMY_UNIT, EFFECT_TARGET.CHOSEN_ENEMY,
  EFFECT_TARGET.CHOSEN_DAMAGED_FRIENDLY_UNIT,
])

export function isChosenTarget(selector: string) {
  return SELECTED_TARGETS.has(selector)
}

export function supportsSide(side?: string) {
  return side === undefined || side === EFFECT_SIDE.FRIENDLY || side === EFFECT_SIDE.ENEMY
}

export function effectOwner(owner: PlayerIndex, side?: string) {
  return side === EFFECT_SIDE.ENEMY ? opponent(owner) : owner
}

export function effectTargetKey(effect: CardEffect, path: string) {
  return effect.targetKey ?? path
}

export function effectUnits(state: BattleState, owner: PlayerIndex, selector: string, sourceId: number): BattleUnit[] {
  const enemy = selector === EFFECT_TARGET.ENEMY_UNITS || selector === EFFECT_TARGET.CHOSEN_ENEMY_UNIT
    || selector === EFFECT_TARGET.CHOSEN_ENEMY
  const chosen = isChosenTarget(selector)
  const damagedOnly = selector === EFFECT_TARGET.CHOSEN_DAMAGED_FRIENDLY_UNIT || selector === EFFECT_TARGET.DAMAGED_FRIENDLY_UNITS
  const board = state.players[enemy ? opponent(owner) : owner].board

  return board.filter((unit): unit is BattleUnit => {
    if (!unit || unit.health <= 0) return false
    if (damagedOnly && unit.health >= unit.maxHealth) return false
    if (selector === EFFECT_TARGET.SELF) return unit.instanceId === sourceId
    if (unit.instanceId !== sourceId && unit.tags.includes(COMBAT_TAGS.IMMUNE)) return false
    if (selector === EFFECT_TARGET.OTHER_FRIENDLY_UNITS && unit.instanceId === sourceId) return false

    return !(enemy && chosen && unit.tags.includes(COMBAT_TAGS.STEALTH))
  })
}

export function unitTargets({ state, owner, source, effect, choices, path, plannedUnits }: EffectContext) {
  const selector = effect.target!
  const units = effectUnits(state, owner, selector, source.instanceId)
  const selected = choices[effectTargetKey(effect, path)]

  if (isChosenTarget(selector)) return units.filter(unit => unit.instanceId === selected)
  if (plannedUnits && selector !== EFFECT_TARGET.SELF) {
    const eligible = plannedUnits.filter(unit => selector !== EFFECT_TARGET.DAMAGED_FRIENDLY_UNITS || unit.damaged)

    return units.filter(unit => eligible.some(target => target.instanceId === unit.instanceId))
  }

  return units
}
