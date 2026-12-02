import { BATTLE_ACTION } from '../../../../constants/battle/rules.ts'
import { actionGroupSize, battleActionGroups } from '../../../battle/actions.ts'
import { opponent } from '../../../battle/players.ts'
import type { BattleState, PlayerIndex } from '../../../battle/types.ts'
import { searchPreviews, type PreviewBudget } from '../../search.ts'
import { sampleCandidates } from './sampleCandidates.ts'

export function publicReplyPenalty(state: BattleState, owner: PlayerIndex, budget: PreviewBudget,
  allowance: number, evaluate: (state: BattleState) => number) {
  if (!allowance || state.result || state.active === owner || state.pendingChoice || state.pendingSummon) return 0

  const enemy = opponent(owner)
  const before = evaluate(state)
  let worst = before
  const groups = [...battleActionGroups(state, enemy, action =>
    action.type === BATTLE_ACTION.ATTACK || action.type === BATTLE_ACTION.POWER)].filter(group => actionGroupSize(group))
  const candidates = sampleCandidates(state, enemy, groups, allowance)

  for (const { next } of searchPreviews(state, enemy, candidates, groups, budget)) {
    if (next.pendingChoice || next.pendingSummon) continue
    worst = Math.min(worst, evaluate(next))
  }

  return worst - before
}
