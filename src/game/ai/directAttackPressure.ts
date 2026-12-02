import { BATTLE_ACTION, HERO_TARGET } from '../../constants/battle/rules.ts'
import { attackActions } from '../battle/combat/combat.ts'
import { heroCanPreventDamage } from '../battle/hooks.ts'
import { opponent } from '../battle/players.ts'
import type { BattleState, PlayerIndex } from '../battle/types.ts'
import { nextAttackPosition } from './nextAttackPosition.ts'

export { nextAttackPosition } from './nextAttackPosition.ts'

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
