import { BATTLE_ACTION } from '../../../../constants/battle/rules.ts'
import type { BattleAction, BattleState, PlayerIndex } from '../../../battle/types.ts'
import { decisionOwner } from '../../search.ts'

export const LEAF = { COMPLETE: 'complete', OPEN: 'open', INTERRUPTED: 'interrupted' } as const
export type Leaf = typeof LEAF[keyof typeof LEAF]

export function followupRules(grouped: boolean) {
  return {
    grouped,
    cost(state: BattleState, action?: BattleAction) {
      return grouped && (state.pendingChoice || state.pendingSummon || action?.type === BATTLE_ACTION.END_TURN) ? 0 : 1
    },
    leaf(next: BattleState, action: BattleAction, turn: number, owner: PlayerIndex): Leaf {
      if (next.result || next.turn !== turn) return LEAF.COMPLETE
      if (decisionOwner(next) !== owner) {
        return grouped && (next.pendingChoice || next.pendingSummon) ? LEAF.INTERRUPTED : LEAF.COMPLETE
      }
      if (action.type === BATTLE_ACTION.END_TURN && !(grouped && (next.pendingChoice || next.pendingSummon))) return LEAF.COMPLETE

      return LEAF.OPEN
    },
  }
}
