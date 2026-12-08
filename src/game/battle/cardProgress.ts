import { effectOwner } from './players.ts'
import { PROJECT_PROGRESS_METRIC } from '../../constants/battle/stats.ts'
import { CONDITION } from '../../constants/cards/effects.ts'
import { STATUS } from '../../constants/battle/mechanics.ts'
import type { CardCondition, CardDefinition, CardEffect } from '../cards/definition.ts'
import { conditionValue } from './resolution/conditions.ts'
import { projectStatValue } from './projects.ts'
import type { BattleState, PlayerIndex } from './types.ts'

export interface CardProgress {
  metric: string
  value: number
  cardId?: string
  goal?: number
  enemy?: boolean
}

export function cardProgress(card: CardDefinition, state: BattleState, owner: PlayerIndex) {
  const counters: CardProgress[] = []
  const player = state.players[owner]

  function addConditions(conditions: readonly CardCondition[] = [], controller = owner) {
    for (const condition of conditions) {
      const side = effectOwner(controller, condition.side)
      const subject = state.players[side]
      const enemy = side !== owner
      const metric = condition.type === CONDITION.GAME_STAT ? condition.stat
        : condition.type === CONDITION.HERO_STATUS ? condition.status : undefined

      if (!metric || counters.some(item => item.metric === metric && item.cardId === condition.cardId && item.enemy === enemy)) continue

      const value = conditionValue(state, subject, condition)

      counters.push({ metric, value, cardId: condition.cardId, enemy })
    }
  }

  function visit(effect: CardEffect, controller: PlayerIndex) {
    addConditions(effect.conditions, controller)
    addConditions(effect.turnLimit?.upgrade?.conditions)
    effect.effects?.forEach(child => visit(child, effectOwner(controller, effect.side)))
    for (const option of effect.options ?? []) {
      addConditions(option.conditions, controller)
      option.effects.forEach(child => visit(child, controller))
    }
    for (const branch of effect.branches ?? []) branch.effects.forEach(child => visit(child, controller))
  }

  addConditions(card.conditions)
  addConditions(card.admissionConditions)
  card.effects.forEach(effect => visit(effect, owner))
  for (const aura of card.auras ?? []) addConditions(aura.conditions)

  if (card.project?.engineerHeartProject) {
    addConditions([{ type: CONDITION.HERO_STATUS, status: STATUS.TECHNOLOGY }])
  }
  if (card.project) {
    const rule = card.project
    const active = player.project
    const value = active?.cardId === card.id ? active.progress
      : rule.retroactive ? Math.min(rule.goal, projectStatValue(state, owner, rule)) : 0

    counters.push({ metric: PROJECT_PROGRESS_METRIC, value, goal: rule.goal })
  }

  return counters
}
