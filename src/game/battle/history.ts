import type { BattleLogEvent, BattleState, PlayerIndex } from './types.ts'

export function recordBattleEvent(state: BattleState, owner: PlayerIndex, event: BattleLogEvent) {
  state.history.push({ ...event, turn: state.turn, owner })
}
