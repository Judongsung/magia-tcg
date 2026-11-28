import { AI_SETTINGS as SCORE } from '../../constants/battleAi.ts'
import { COMBAT_TAGS } from '../../constants/battle.ts'
import { cardsById } from '../../data/cards/index.ts'
import { inFormation } from '../battle/auras.ts'
import { opponent } from '../battle/setup.ts'
import type { BattleState, PlayerIndex } from '../battle/types.ts'
import type { Strategy } from './strategy.ts'

function boardValue(state: BattleState, side: PlayerIndex, profile: Strategy) {
  let total = 0

  for (const unit of state.players[side].board) {
    if (!unit) continue

    total += SCORE.minion + profile.swarm + unit.attack * (1 + profile.aggression) + unit.health * profile.preservation
    if (unit.tags.includes(COMBAT_TAGS.SHIELD)) total += SCORE.shield
    if (unit.tags.includes(COMBAT_TAGS.TAUNT)) total += SCORE.taunt
    if (inFormation(state, side, unit)) total += SCORE.formation
    total += unit.equipment?.length ?? 0
    total -= Math.min(unit.health, unit.statuses?.poison?.stacks ?? 0) * profile.control
  }
  if (state.pendingSummon?.boardOwner === side) total += SCORE.pendingSummon

  return total
}

export function evaluatePosition(state: BattleState, owner: PlayerIndex, profile: Strategy) {
  if (state.result) return state.result.winner === null ? 0 : state.result.winner === owner ? SCORE.win : -SCORE.win

  const other = opponent(owner)
  const own = state.players[owner]
  const enemy = state.players[other]
  const project = own.project
  const pressure = enemy.board.reduce((sum, unit) => sum + (unit?.attack ?? 0), 0)
  const danger = Math.max(0, pressure + 1 - own.health)
  const board = boardValue(state, owner, profile) - (SCORE.enemyBoard + profile.control) * boardValue(state, other, profile)
  let value = board + own.health * profile.preservation - enemy.health * (SCORE.faceDamage + profile.aggression) - danger * SCORE.dangerPenalty

  value += own.hand.length * (1 + profile.resource) + own.mana * SCORE.manaValue
  for (const entry of own.hand) {
    const card = cardsById.get(entry.cardId)!

    value += Math.min(card.cost, own.maxMana) * SCORE.cardPotential
    value += ((entry.nextUseCostReduction ?? 0) - (entry.costAdjustment ?? 0)) * SCORE.discount
  }
  if (project) {
    const goal = cardsById.get(project.cardId)!.project!.goal

    value += profile.engine * (SCORE.project + SCORE.projectProgress * project.progress / goal)
  }

  return value
}
