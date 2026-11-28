import { BATTLE_PHASE, BATTLE_ACTION, COMBAT_TAGS } from '../../constants/battle.ts'
import { opponent } from './setup.ts'
import type { AttackTarget, BattleAction, BattlePlayer, BattleState, BattleUnit, PlayerIndex } from './types.ts'

export function attackActions(state: BattleState, owner: PlayerIndex): BattleAction[] {
  const defenders = state.players[opponent(owner)].board.filter(
    (unit): unit is BattleUnit => unit !== null && !unit.tags.includes(COMBAT_TAGS.STEALTH),
  )
  const taunts = defenders.filter(unit => unit.tags.includes(COMBAT_TAGS.TAUNT))
  const targets = (taunts.length ? taunts : defenders).map(unit => unit.instanceId)
  const actions: BattleAction[] = []
  for (const unit of state.players[owner].board) {
    if (!unit || unit.attacked || unit.attack <= 0) continue
    const fresh = unit.summonedTurn === state.turn
    const charge = unit.tags.includes(COMBAT_TAGS.CHARGE)
    if (fresh && !charge && !unit.tags.includes(COMBAT_TAGS.RUSH)) continue
    for (const target of targets) actions.push({ type: BATTLE_ACTION.ATTACK, attackerId: unit.instanceId, target })
    if (!taunts.length && (!fresh || charge)) actions.push({ type: BATTLE_ACTION.ATTACK, attackerId: unit.instanceId, target: 'hero' })
  }
  return actions
}

function damageUnit(unit: BattleUnit, amount: number) {
  if (amount <= 0) return 0
  if (unit.tags.includes(COMBAT_TAGS.SHIELD)) {
    unit.tags = unit.tags.filter(tag => tag !== COMBAT_TAGS.SHIELD)
    return 0
  }
  const dealt = Math.min(amount, unit.health)
  unit.health -= dealt
  return dealt
}

function removeDead(player: BattlePlayer) {
  player.board.forEach((unit, slot) => {
    if (unit && unit.health === 0) {
      player.board[slot] = null
      player.graveyard.push({ instanceId: unit.instanceId, cardId: unit.cardId })
    }
  })
}

export function resolveAttack(state: BattleState, owner: PlayerIndex, attackerId: number, target: AttackTarget) {
  const player = state.players[owner]
  const enemy = state.players[opponent(owner)]
  const attacker = player.board.find(unit => unit?.instanceId === attackerId)!
  attacker.attacked = true
  attacker.tags = attacker.tags.filter(tag => tag !== COMBAT_TAGS.STEALTH)
  let dealt: number
  if (target === 'hero') {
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
  removeDead(player)
  removeDead(enemy)
  if (enemy.health === 0) {
    state.phase = BATTLE_PHASE.FINISHED
    state.result = { winner: owner, reason: 'hero-defeated' }
  }
}
