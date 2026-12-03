import { BATTLE_END_REASON, BATTLE_PHASE } from '../../constants/battle/rules.ts'
import type { BattleState, PlayerIndex } from './types.ts'

const OBJECTIVE_OPPONENT_HEALTH_FLOOR = 1

export function isVictorySpell(state: BattleState | undefined, owner: PlayerIndex | undefined, cardId: string) {
  const objective = state?.spellObjective

  return objective !== undefined && objective.owner === owner && objective.cardId === cardId
}

export function spellObjectiveHealthFloor(state: BattleState, owner: PlayerIndex) {
  return state.spellObjective && state.spellObjective.owner !== owner ? OBJECTIVE_OPPONENT_HEALTH_FLOOR : 0
}

export function recordSpellObjectiveDamage(state: BattleState, attacker: PlayerIndex | undefined, defender: PlayerIndex, amount: number) {
  const objective = state.spellObjective

  if (objective && objective.owner === attacker && attacker !== defender) objective.damage += amount
}

export function completeSpellObjective(state: BattleState, owner: PlayerIndex) {
  state.phase = BATTLE_PHASE.FINISHED
  state.result = { winner: owner, reason: BATTLE_END_REASON.VICTORY_SPELL }
}
