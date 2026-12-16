import { BATTLE_FIELD } from '../../../src/constants/battle/rules.ts'
import { attackActions } from '../../../src/game/battle/combat/combat.ts'
import { applyBattleAction, type BattleAction, type BattleState, type PlayerIndex } from '../../../src/game/battle/index.ts'
import { opponent } from '../../../src/game/battle/players.ts'
import { planningPosition } from '../../../src/game/ai/planning.ts'
import { decisionOwner } from '../../../src/game/ai/search.ts'
import { MAX_ACTIONS } from '../../ai-simulation/matches/match.ts'
import { turnBoundary, type Policy } from '../selfplay/turn.ts'

export const CHANGE_COLUMNS = ['health', 'units', 'readyAttack', 'enemyHealth', 'enemyUnits', 'enemyReadyAttack']
export const TRANSITION_COLUMNS = [...CHANGE_COLUMNS, 'pending', 'passed', 'terminal']

function measurements(state: BattleState, owner: PlayerIndex) {
  const { view } = planningPosition(state, owner)

  return [owner, opponent(owner)].flatMap(side => {
    const player = view.players[side]
    const attackers = new Set(attackActions(view, side).flatMap(a => BATTLE_FIELD.ATTACKER_ID in a ? [a.attackerId] : []))
    let units = 0, attack = 0
    for (const unit of player.board) {
      if (!unit || unit.health <= 0) continue
      units++
      if (attackers.has(unit.instanceId)) attack += unit.attack
    }

    return [player.health, units, attack]
  })
}

// Each alternative starts from the same sampled world. Observe the first decision
// boundary, then follow a frozen policy until control passes or the game ends.
export function transitionTargets(start: BattleState, moves: BattleAction[], follow: Policy) {
  const owner = decisionOwner(start)
  const before = measurements(start, owner)

  function target(state: BattleState) {
    const change = measurements(state, owner).map((value, i) => value - before[i])

    return [...change, Number(!!state.pendingChoice || !!state.pendingSummon),
      Number(state.turn !== start.turn), Number(!!state.result)]
  }

  return moves.map(move => {
    let state = applyBattleAction(start, owner, move)
    const immediate = target(state)
    for (let steps = 1; steps <= MAX_ACTIONS; steps++) {
      if (state.result || (state.turn !== start.turn && turnBoundary(state))) {
        return [immediate, target(state)]
      }
      const side = decisionOwner(state)
      const next = follow(state, side)
      if (!next) throw new Error('Missing action in transition rollout')
      state = applyBattleAction(state, side, next)
      state.history.length = 0
    }
    throw new Error('Transition rollout exceeded action limit')
  })
}
