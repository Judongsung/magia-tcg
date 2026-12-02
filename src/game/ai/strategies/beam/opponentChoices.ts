import { actionAt, actionGroupSize, battleActionGroups } from '../../../battle/actions.ts'
import { attackActions } from '../../../battle/combat/combat.ts'
import { previewBattleAction } from '../../../battle/index.ts'
import type { BattleState, PlayerIndex } from '../../../battle/types.ts'
import { decisionOwner, winningHeroAttack, type PreviewBudget } from '../../search.ts'

// Resolve compulsory replies only. A new turn belongs to the ordinary turn boundary.
export function resolveOpponentChoices(start: BattleState, owner: PlayerIndex, turn: number, budget: PreviewBudget,
  evaluate: (state: BattleState) => number) {
  let worst: BattleState | undefined
  let lowest = Infinity
  let allWinning = true
  let exhaustive = true

  function explore(state: BattleState) {
    const actor = decisionOwner(state)

    if (state.result || state.turn !== turn || actor === owner || !(state.pendingSummon || state.pendingChoice)) {
      const canAttack = !state.result && state.turn === turn && state.active === owner && !state.pendingChoice && !state.pendingSummon
      const winning = state.result?.winner === owner ||
        (canAttack && Boolean(winningHeroAttack(state, owner, attackActions(state, owner), new Set(), budget)))
      const value = winning ? Infinity : evaluate(state)

      if (!worst || value < lowest) {
        worst = state
        lowest = value
      }
      if (!winning) allWinning = false

      return
    }

    for (const group of battleActionGroups(state, actor)) {
      const count = actionGroupSize(group)

      for (let index = 0n; index < count; index++) {
        if (budget.used >= budget.limit) {
          exhaustive = false
          return
        }

        const action = actionAt(group, index)!

        budget.used++
        explore(previewBattleAction(state, actor, state.randomState, action, group)!)
      }
    }
  }

  explore(start)

  return { state: worst, forcedWin: Boolean(worst) && exhaustive && allWinning }
}
