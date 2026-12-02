import { BATTLE_ACTION, HERO_TARGET } from '../../constants/battle/rules.ts'
import { STATUS } from '../../constants/battle/mechanics.ts'
import { tickStatus } from '../battle/board/status.ts'
import { attackActions } from '../battle/combat/combat.ts'
import { heroCanPreventDamage } from '../battle/hooks.ts'
import { opponent } from '../battle/players.ts'
import type { BattleState, BattleUnit, PlayerIndex } from '../battle/types.ts'

function readyNextTurn(unit: BattleUnit | null) {
  if (!unit) return null

  const cooling = unit.statuses?.[STATUS.COOLING]
  if (!cooling) return unit.attacked ? { ...unit, attacked: false } : unit

  const statuses = { ...unit.statuses, [STATUS.COOLING]: { ...cooling } }

  tickStatus(statuses, STATUS.COOLING)

  return { ...unit, attacked: false, statuses }
}

// The input is the AI's masked planning view. Estimate direct hits with the board as it stands.
export function nextAttackPosition(view: BattleState, attacker: PlayerIndex) {
  if (view.active === attacker) return view

  const current = view.players[attacker]
  const players: BattleState['players'] = [...view.players]

  players[attacker] = { ...current, board: current.board.map(readyNextTurn) }

  return { ...view, players, active: attacker, turn: view.turn + 1 }
}

export function directAttackPressure(view: BattleState, defender: PlayerIndex) {
  const attacker = opponent(defender)
  const position = nextAttackPosition(view, attacker)
  const board = position.players[attacker].board
  let pressure = 0
  let smallestHit = Infinity

  for (const action of attackActions(position, attacker)) {
    if (action.type !== BATTLE_ACTION.ATTACK || action.target !== HERO_TARGET) continue

    const unit = board.find(entry => entry?.instanceId === action.attackerId)!

    pressure += unit.attack
    smallestHit = Math.min(smallestHit, unit.attack)
  }
  if (pressure && heroCanPreventDamage(position, defender)) pressure -= smallestHit

  return pressure
}
