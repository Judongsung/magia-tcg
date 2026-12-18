import { BATTLE_ACTION, BATTLE_PHASE, HERO_TARGET } from '../../../src/constants/battle/rules.ts'
import { decisionOwner } from '../../../src/game/ai/search.ts'
import { actionAt, actionGroupSize, battleActionGroups } from '../../../src/game/battle/actions.ts'
import { attackActions } from '../../../src/game/battle/combat/combat.ts'
import { applyBattleAction } from '../../../src/game/battle/index.ts'
import { opponent } from '../../../src/game/battle/players.ts'
import type { BattleState } from '../../../src/game/battle/types.ts'

const LOW_HEALTH = 10
const SEARCH_LIMIT = 96

// Only certify the recorded world. Any winning path (even with a cooperative
// opponent), missing continuation or unfinished search disqualifies the position.
export function verifiedNearLethal(start: BattleState, limit = SEARCH_LIMIT) {
  const { active, turn } = start
  if (start.phase !== BATTLE_PHASE.PLAYING || start.result || start.pendingChoice || start.pendingSummon ||
      start.players[opponent(active)].health > LOW_HEALTH) return false

  const attacks = attackActions(start, active)
  if (!attacks.some(a => a.type === BATTLE_ACTION.ATTACK && a.target === HERO_TARGET) ||
      !attacks.some(a => a.type === BATTLE_ACTION.ATTACK && a.target !== HERO_TARGET)) return false

  let remaining = limit
  function excludesWin(state: BattleState): boolean {
    if (state.result) return state.result.winner !== active
    if (state.turn !== turn || state.active !== active) return true

    const owner = decisionOwner(state)
    let visited = false
    for (const group of battleActionGroups(state, owner, a => a.type !== BATTLE_ACTION.SURRENDER)) {
      const size = actionGroupSize(group)
      if (size > remaining) return false
      for (let i = 0n; i < size; i++) {
        if (remaining <= 0) return false
        remaining--
        visited = true
        const next = applyBattleAction(state, owner, actionAt(group, i)!)
        if (!excludesWin(next)) return false
      }
    }

    return visited
  }

  return excludesWin({ ...start, history: [] })
}
