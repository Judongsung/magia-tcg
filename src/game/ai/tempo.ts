import { BATTLE_ACTION, COMBAT_TAGS, HERO_TARGET } from '../../constants/battle/rules.ts'
import { attackActions } from '../battle/combat/combat.ts'
import { opponent } from '../battle/players.ts'
import type { BattleState, PlayerIndex } from '../battle/types.ts'
import { nextAttackPosition } from './directAttackPressure.ts'

// Board attack left after the opponent's best single ordinary trade, using the public planning view.
export function remainingBoardAttack(view: BattleState, owner: PlayerIndex) {
  const board = view.players[owner].board
  const total = board.reduce((sum, unit) => sum + (unit && unit.health > 0 ? Math.max(0, unit.attack) : 0), 0)

  if (!total) return 0

  const other = opponent(owner)
  const reply = nextAttackPosition(view, other)
  let largestLoss = 0

  for (const action of attackActions(reply, other)) {
    if (action.type !== BATTLE_ACTION.ATTACK || action.target === HERO_TARGET) continue

    const target = board.find(unit => unit?.instanceId === action.target)!
    if (target.attack <= largestLoss || target.tags.includes(COMBAT_TAGS.SHIELD)) continue

    const attacker = reply.players[other].board.find(unit => unit?.instanceId === action.attackerId)!
    if (attacker.attack >= target.health) largestLoss = target.attack
  }

  return total - largestLoss
}
