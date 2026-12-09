import { EFFECT, TRIGGER } from '../../../constants/cards/effects.ts'
import type { CardEffect } from '../../cards/definition.ts'
import type { BattleState, PlayerIndex } from '../types.ts'
import { conditionsMet } from './conditions.ts'

export interface PreparedPlayEffect extends CardEffect {
  definitionIndex?: number
}

export function prepareUnitPlay(state: BattleState, owner: PlayerIndex, effects: CardEffect[]): PreparedPlayEffect[] {
  function prepare(rules: CardEffect[], root: boolean): PreparedPlayEffect[] {
    const result: PreparedPlayEffect[] = []

    for (const [index, rule] of rules.entries()) {
      if (root && rule.trigger !== TRIGGER.PLAY) continue
      if (!conditionsMet(state, owner, rule.conditions)) continue

      // Keep selection keys tied to the original definition, even when earlier effects were skipped.
      const effect: PreparedPlayEffect = { ...rule, definitionIndex: index }
      delete effect.conditions
      if (rule.options) {
        const choose = rule.type === EFFECT.CHOOSE_ONE
        effect.options = rule.options.filter(option => !choose || conditionsMet(state, owner, option.conditions))
          .map(option => ({ ...option, effects: prepare(option.effects, false) }))
      }
      if (rule.branches) {
        effect.branches = rule.branches.map(branch => ({ ...branch, effects: prepare(branch.effects, false) }))
      }
      // Scheduled effects and reactions keep their conditions until their own event fires.
      result.push(effect)
    }

    return result
  }

  return prepare(effects, true)
}
