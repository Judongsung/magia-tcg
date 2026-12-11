import { BATTLE_ACTION, COMBAT_TAGS, HERO_TARGET } from '../../constants/battle/rules.ts'
import { attackActions } from '../battle/combat/combat.ts'
import { resolveAttackDefender } from '../battle/combat/attackDefender.ts'
import { opponent } from '../battle/players.ts'
import type { BattleState, PlayerIndex } from '../battle/types.ts'
import { nextAttackPosition } from './nextAttackPosition.ts'

export function friendlyAttack(view: BattleState, owner: PlayerIndex) {
  return view.players[owner].board.reduce((sum, unit) => sum + (unit && unit.health > 0 ? Math.max(0, unit.attack) : 0), 0)
}

export function tradeLossPenalty(view: BattleState, owner: PlayerIndex) {
  const board = view.players[owner].board
  const other = opponent(owner)
  const reply = nextAttackPosition(view, other)
  let largestLoss = 0

  for (const action of attackActions(reply, other)) {
    if (action.type !== BATTLE_ACTION.ATTACK || action.target === HERO_TARGET) continue

    const target = resolveAttackDefender(board, action.attackerId, action.target)!
    if (target.attack <= largestLoss || target.tags.includes(COMBAT_TAGS.SHIELD)) continue

    const attacker = reply.players[other].board.find(unit => unit?.instanceId === action.attackerId)!
    if (attacker.attack >= target.health) largestLoss = target.attack
  }

  return -largestLoss
}

export function remainingBoardAttack(view: BattleState, owner: PlayerIndex) {
  const total = friendlyAttack(view, owner)

  return total ? total + tradeLossPenalty(view, owner) : 0
}
