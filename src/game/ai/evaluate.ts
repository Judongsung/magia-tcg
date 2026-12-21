import { inFormation } from '../battle/board/positions.ts'
import { opponent } from '../battle/players.ts'
import { STATUS } from '../../constants/battle/mechanics.ts'
import { AI_SETTINGS as SCORE, type EvaluationWeights } from '../../constants/battle/ai.ts'
import { BATTLE_RULES, COMBAT_TAGS, MANA_TOKEN_ID } from '../../constants/battle/rules.ts'
import { battleCards } from '../battle/cards/cardCatalog.ts'
import { hasActiveTaunt } from '../battle/board/concealment.ts'
import { heroCanPreventDamage } from '../battle/hooks.ts'
import type { BattleState, PlayerIndex } from '../battle/types.ts'
import type { Strategy } from './strategy.ts'
import { remainingBoardAttack } from './tempo.ts'
import { synergyBonus } from './synergy.ts'

export function createPositionScorer(root: BattleState, owner: PlayerIndex, profile: Strategy, weights: EvaluationWeights,
  evaluate = evaluatePosition) {
  const weight = (profile.synergy ?? 0) * weights.SYNERGY
  const synergy = weight ? synergyBonus(root, owner) : undefined

  return (next: BattleState) => evaluate(next, owner, profile, weights) + (synergy ? weight * synergy(next) : 0)
}

function boardValue(state: BattleState, side: PlayerIndex, profile: Strategy, weights: EvaluationWeights) {
  let total = 0

  for (const unit of state.players[side].board) {
    if (!unit) continue

    total += weights.MINION + profile.swarm + unit.attack * (1 + profile.aggression) + unit.health * profile.preservation
    if (unit.tags.includes(COMBAT_TAGS.SHIELD)) total += weights.SHIELD
    if (hasActiveTaunt(unit)) total += weights.TAUNT
    if (inFormation(state, side, unit)) total += weights.FORMATION
    total += unit.equipment?.length ?? 0
    total -= Math.min(unit.health, unit.statuses?.[STATUS.POISON]?.stacks ?? 0) * profile.control
  }
  if (state.pendingSummon?.boardOwner === side) total += weights.PENDING_SUMMON

  return total
}

function totalAttack(state: BattleState, defender: PlayerIndex) {
  return state.players[opponent(defender)].board.reduce((sum, unit) => sum + (unit?.attack ?? 0), 0)
}

export function evaluatePosition(state: BattleState, owner: PlayerIndex, profile: Strategy, weights: EvaluationWeights = SCORE,
  attackPressure = totalAttack, tempoValue = remainingBoardAttack) {
  if (state.result) return state.result.winner === null ? 0 : state.result.winner === owner ? SCORE.WIN : -SCORE.WIN

  const other = opponent(owner)
  const own = state.players[owner]
  const enemy = state.players[other]
  const project = own.project
  // The next turn refills mana, so unspent mana has no value after passing.
  const availableMana = state.active === owner ? own.mana : 0
  const pressure = attackPressure(state, owner)
  const danger = Math.max(0, pressure + 1 - own.health)
  const board = boardValue(state, owner, profile, weights) - (weights.ENEMY_BOARD + profile.control) * boardValue(state, other, profile, weights)
  let value = board + own.health * profile.preservation - enemy.health * (weights.FACE_DAMAGE + profile.aggression) - danger * weights.DANGER_PENALTY

  if (heroCanPreventDamage(state, other)) value -= weights.SHIELD
  if (profile.tempo) value += profile.tempo * tempoValue(state, owner)
  value += own.hand.length * (1 + profile.resource) + availableMana * weights.MANA_VALUE

  // Weight integer totals once so reordering the same hand cannot break a tie.
  let potential = 0
  let discount = 0
  for (const entry of own.hand) {
    const card = battleCards(state).get(entry.cardId)!

    potential += Math.min(card.cost, own.maxMana)
    discount += (entry.nextUseCostReduction ?? 0) + (entry.handCostReduction ?? 0) - (entry.costAdjustment ?? 0)
    if (entry.cardId === MANA_TOKEN_ID) {
      const maxMana = Math.max(own.maxMana, BATTLE_RULES.MANA_GROWTH)
      const reserve = Math.max(0, SCORE.MANA_TOKEN_RESERVE_FADE - maxMana)
      const fadeRange = SCORE.MANA_TOKEN_RESERVE_FADE - BATTLE_RULES.MANA_GROWTH

      value += weights.MANA_TOKEN_RESERVE * (reserve / fadeRange)
    }
  }
  value += potential * weights.CARD_POTENTIAL + discount * weights.DISCOUNT

  if (project) {
    const goal = battleCards(state).get(project.cardId)!.project!.goal

    value += profile.engine * (weights.PROJECT + weights.PROJECT_PROGRESS * project.progress / goal)
  }

  return value
}
