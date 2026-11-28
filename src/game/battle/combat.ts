import { BATTLE_ACTION, COMBAT_TAGS, HERO_TARGET } from '../../constants/battle.ts'
import { checkHeroDefeats } from './result.ts'
import { opponent } from './setup.ts'
import { resolveDeaths } from './effects.ts'
import { damageUnit } from './effects/damage.ts'
import type { AttackTarget, BattleAction, BattleState, BattleUnit, PlayerIndex } from './types.ts'

export function attackActions(state: BattleState, owner: PlayerIndex): BattleAction[] {
  const visibleDefenders = state.players[opponent(owner)].board.filter(
    (unit): unit is BattleUnit => unit !== null && !unit.tags.includes(COMBAT_TAGS.STEALTH),
  )
  const taunts = visibleDefenders.filter(unit => unit.tags.includes(COMBAT_TAGS.TAUNT))
  const unitTargets = taunts.length > 0 ? taunts : visibleDefenders

  const actions: BattleAction[] = []

  for (const unit of state.players[owner].board) {
    if (!unit || unit.attacked || unit.attack <= 0) continue

    const summonedThisTurn = unit.summonedTurn === state.turn
    const hasCharge = unit.tags.includes(COMBAT_TAGS.CHARGE)

    if (summonedThisTurn && !hasCharge && !unit.tags.includes(COMBAT_TAGS.RUSH)) continue

    for (const defender of unitTargets) {
      actions.push({ type: BATTLE_ACTION.ATTACK, attackerId: unit.instanceId, target: defender.instanceId })
    }
    if (taunts.length === 0 && (!summonedThisTurn || hasCharge)) {
      actions.push({ type: BATTLE_ACTION.ATTACK, attackerId: unit.instanceId, target: HERO_TARGET })
    }
  }

  return actions
}

export function resolveAttack(state: BattleState, owner: PlayerIndex, attackerId: number, target: AttackTarget) {
  const player = state.players[owner]
  const enemy = state.players[opponent(owner)]
  const attacker = player.board.find(unit => unit?.instanceId === attackerId)!

  attacker.attacked = true
  attacker.tags = attacker.tags.filter(tag => tag !== COMBAT_TAGS.STEALTH)

  let dealt: number

  if (target === HERO_TARGET) {
    dealt = Math.min(attacker.attack, enemy.health)
    enemy.health -= dealt
  } else {
    const defender = enemy.board.find(unit => unit?.instanceId === target)!

    dealt = damageUnit(defender, attacker.attack)
    damageUnit(attacker, defender.attack)
  }

  if (attacker.tags.includes(COMBAT_TAGS.LIFESTEAL)) {
    player.health = Math.min(player.maxHealth, player.health + dealt)
  }

  resolveDeaths(state)
  checkHeroDefeats(state)
}
