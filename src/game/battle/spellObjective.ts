import type { BattleState, PlayerIndex } from './types.ts'

const OBJECTIVE_OPPONENT_HEALTH_FLOOR = 1

export function isVictorySpell(state: BattleState | undefined, owner: PlayerIndex | undefined, cardId: string) {
  const objective = state?.spellObjective

  return objective !== undefined && objective.owner === owner && objective.cardId === cardId
}

export function spellObjectiveHealthFloor(state: BattleState, owner: PlayerIndex) {
  return state.spellObjective && state.spellObjective.owner !== owner ? OBJECTIVE_OPPONENT_HEALTH_FLOOR : 0
}
