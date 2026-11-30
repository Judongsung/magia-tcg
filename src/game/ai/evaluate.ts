import { inFormation } from '../battle/board/positions.ts'
import { opponent } from '../battle/players.ts'
import { STATUS } from '../../constants/battle/mechanics.ts'
import { AI_SETTINGS as SCORE } from '../../constants/battle/ai.ts'
import { COMBAT_TAGS } from '../../constants/battle/rules.ts'
import { cardsById } from '../../data/cards/index.ts'
import { hasActiveTaunt } from '../battle/board/concealment.ts'
import { heroCanPreventDamage } from '../battle/hooks.ts'
import type { BattleState, PlayerIndex } from '../battle/types.ts'
import type { Strategy } from './strategy.ts'

function boardValue(state: BattleState, side: PlayerIndex, profile: Strategy) {
  let total = 0

  for (const unit of state.players[side].board) {
    if (!unit) continue

    total += SCORE.MINION + profile.swarm + unit.attack * (1 + profile.aggression) + unit.health * profile.preservation
    if (unit.tags.includes(COMBAT_TAGS.SHIELD)) total += SCORE.SHIELD
    if (hasActiveTaunt(unit)) total += SCORE.TAUNT
    if (inFormation(state, side, unit)) total += SCORE.FORMATION
    total += unit.equipment?.length ?? 0
    total -= Math.min(unit.health, unit.statuses?.[STATUS.POISON]?.stacks ?? 0) * profile.control
  }
  if (state.pendingSummon?.boardOwner === side) total += SCORE.PENDING_SUMMON

  return total
}

export function evaluatePosition(state: BattleState, owner: PlayerIndex, profile: Strategy) {
  if (state.result) return state.result.winner === null ? 0 : state.result.winner === owner ? SCORE.WIN : -SCORE.WIN

  const other = opponent(owner)
  const own = state.players[owner]
  const enemy = state.players[other]
  const project = own.project
  const pressure = enemy.board.reduce((sum, unit) => sum + (unit?.attack ?? 0), 0)
  const danger = Math.max(0, pressure + 1 - own.health)
  const board = boardValue(state, owner, profile) - (SCORE.ENEMY_BOARD + profile.control) * boardValue(state, other, profile)
  let value = board + own.health * profile.preservation - enemy.health * (SCORE.FACE_DAMAGE + profile.aggression) - danger * SCORE.DANGER_PENALTY

  if (heroCanPreventDamage(state, other)) value -= SCORE.SHIELD
  value += own.hand.length * (1 + profile.resource) + own.mana * SCORE.MANA_VALUE
  for (const entry of own.hand) {
    const card = cardsById.get(entry.cardId)!

    value += Math.min(card.cost, own.maxMana) * SCORE.CARD_POTENTIAL
    value += ((entry.nextUseCostReduction ?? 0) - (entry.costAdjustment ?? 0)) * SCORE.DISCOUNT
  }
  if (project) {
    const goal = cardsById.get(project.cardId)!.project!.goal

    value += profile.engine * (SCORE.PROJECT + SCORE.PROJECT_PROGRESS * project.progress / goal)
  }

  return value
}
