import { AI_SETTINGS } from '../../constants/battle/ai.ts'
import { BATTLE_ACTION } from '../../constants/battle/rules.ts'
import { hasActiveTaunt } from '../battle/board/concealment.ts'
import { attackActions } from '../battle/combat/combat.ts'
import { previewBattleAction } from '../battle/index.ts'
import { opponent } from '../battle/players.ts'
import type { BattleAction, BattleState, PlayerIndex } from '../battle/types.ts'
import { winningHeroAttack, type PreviewBudget } from './search.ts'

type Attack = Extract<BattleAction, { type: typeof BATTLE_ACTION.ATTACK }>

function tauntAttacks(state: BattleState, owner: PlayerIndex, attacks: BattleAction[]) {
  const taunts = new Set(state.players[opponent(owner)].board.flatMap(unit => unit && hasActiveTaunt(unit) ? [unit.instanceId] : []))

  if (!taunts.size) return []

  const attackById = new Map(state.players[owner].board.flatMap(unit => unit ? [[unit.instanceId, unit.attack] as const] : []))

  return attacks.filter((action): action is Attack => action.type === BATTLE_ACTION.ATTACK &&
    typeof action.target === 'number' && taunts.has(action.target))
    .sort((left, right) => attackById.get(left.attackerId)! - attackById.get(right.attackerId)!)
}

export function winningAttackThroughTaunt(view: BattleState, owner: PlayerIndex, attacks: BattleAction[],
  holding: Set<number>, budget: PreviewBudget) {
  let frontier = tauntAttacks(view, owner, attacks).map(action => ({ state: view, action, first: action }))

  // Try single trades before two-hit clears. Only an engine-confirmed victory promotes the opening.
  for (let depth = 1; depth <= AI_SETTINGS.TAUNT_CLEAR_MAX_ATTACKS && frontier.length; depth++) {
    const followups: typeof frontier = []

    for (const { state, action, first } of frontier) {
      if (budget.used >= budget.limit) return

      budget.used++
      const next = previewBattleAction(state, owner, state.randomState, action)

      if (!next) continue
      if (next.result?.winner === owner) return first
      if (next.result || next.turn !== view.turn || next.active !== owner || next.pendingChoice || next.pendingSummon) continue

      const legal = attackActions(next, owner)

      if (winningHeroAttack(next, owner, legal, holding, budget)) return first
      if (depth < AI_SETTINGS.TAUNT_CLEAR_MAX_ATTACKS) {
        for (const followup of tauntAttacks(next, owner, legal)) followups.push({ state: next, action: followup, first })
      }
    }
    frontier = followups
  }
}
