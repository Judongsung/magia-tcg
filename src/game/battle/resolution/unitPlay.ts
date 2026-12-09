import { isChosenTarget, EFFECT, TRIGGER, isBoardPositionTarget } from '../../../constants/cards/effects.ts'
import type { CardEffect } from '../../cards/definition.ts'
import { targetCandidates } from '../effects/targets.ts'
import type { BattleCard, BattleState, PlayerIndex } from '../types.ts'
import { conditionsMet } from './conditions.ts'

export interface PreparedPlayEffect extends CardEffect {
  definitionIndex?: number
  playTargets?: (string | number)[]
  playSecondaryTargets?: (string | number)[]
}

export function prepareUnitPlay(state: BattleState, owner: PlayerIndex, source: BattleCard,
  effects: CardEffect[], deferred: boolean): PreparedPlayEffect[] {
  function targets(selector: string | undefined, effect: CardEffect) {
    if (selector && !isChosenTarget(selector) && !isBoardPositionTarget(selector)) return targetCandidates(state, owner, source.instanceId, selector, effect)
  }

  function prepare(rules: CardEffect[], root: boolean, captureTargets: boolean): PreparedPlayEffect[] {
    const result: PreparedPlayEffect[] = []

    for (const [index, rule] of rules.entries()) {
      if (root && rule.trigger !== TRIGGER.PLAY) continue
      if (!conditionsMet(state, owner, rule.conditions)) continue

      // Keep selection keys tied to the original definition, even when earlier effects were skipped.
      const effect: PreparedPlayEffect = { ...rule, definitionIndex: index }
      delete effect.conditions
      if (captureTargets) {
        effect.playTargets = targets(rule.target, rule)
        effect.playSecondaryTargets = targets(rule.secondaryTarget, rule)
      }
      if (rule.options) {
        const choose = rule.type === EFFECT.CHOOSE_ONE
        effect.options = rule.options.filter(option => !choose || conditionsMet(state, owner, option.conditions))
          .map(option => ({ ...option, effects: prepare(option.effects, false, choose && captureTargets) }))
      }
      if (rule.branches) {
        effect.branches = rule.branches.map(branch => ({ ...branch, effects: prepare(branch.effects, false, false) }))
      }
      // Scheduled effects and reactions keep their conditions until their own event fires.
      result.push(effect)
    }

    return result
  }

  return prepare(effects, true, deferred)
}
