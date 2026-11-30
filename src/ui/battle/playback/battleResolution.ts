import { applyBattleAction } from '../../../game/battle/index.ts'
import type { BattleAction, BattleState, PlayerIndex } from '../../../game/battle/types.ts'

export interface BattleResolution {
  next: BattleState
  checkpoints: BattleState[]
}

export function resolveBattleAction(state: BattleState, owner: PlayerIndex, action: BattleAction): BattleResolution {
  const checkpoints: BattleState[] = []
  const next = applyBattleAction(state, owner, action, snapshot => checkpoints.push(snapshot))

  return { next, checkpoints }
}
