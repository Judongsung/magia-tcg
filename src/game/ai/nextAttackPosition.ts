import { STATUS } from '../../constants/battle/mechanics.ts'
import { tickStatus } from '../battle/board/status.ts'
import type { BattleState, BattleUnit, PlayerIndex } from '../battle/types.ts'

function readyNextTurn(unit: BattleUnit | null) {
  if (!unit) return null

  const cooling = unit.statuses?.[STATUS.COOLING]

  if (!cooling) return unit.attacked ? { ...unit, attacked: false } : unit

  const statuses = { ...unit.statuses, [STATUS.COOLING]: { ...cooling } }

  tickStatus(statuses, STATUS.COOLING)

  return { ...unit, attacked: false, statuses }
}

// Project attack readiness on the masked board without playing out the opponent's turn.
export function nextAttackPosition(view: BattleState, attacker: PlayerIndex) {
  if (view.active === attacker) return view

  const current = view.players[attacker]
  const players: BattleState['players'] = [...view.players]

  players[attacker] = { ...current, board: current.board.map(readyNextTurn) }

  return { ...view, players, active: attacker, turn: view.turn + 1 }
}
