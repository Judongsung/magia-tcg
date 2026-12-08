import { activePositionBonuses, inFormation } from '../board/positions.ts'
import { unitAtSlot } from '../board/board.ts'
import { TRIGGER } from '../../../constants/cards/effects.ts'
import { hasActiveTaunt, revealUnit } from '../board/concealment.ts'
import { queueTrigger } from '../resolution/events.ts'
import { opponent } from '../players.ts'
import { BATTLE_EVENT, RESOLUTION_STEP } from '../../../constants/battle/events.ts'
import { BATTLE_ACTION, COMBAT_TAGS, HERO_TARGET } from '../../../constants/battle/rules.ts'
import { HEART, MECHANICS, STATUS, DAMAGE_KIND } from '../../../constants/battle/mechanics.ts'
import { STAT } from '../../../constants/battle/stats.ts'
import { battleCards } from '../cardCatalog.ts'
import { grantTag } from '../board/auras.ts'
import { addStat } from '../resolution/conditions.ts'
import { dealDamage, healHero, loseTag } from './damage.ts'
import { heroCanBeAttacked } from '../hooks.ts'
import { cardSubject, heroSubject, recordBattleEvent } from '../history.ts'
import type { AttackTarget, BattleAction, BattleState, BattleUnit, PlayerIndex, ResolutionStep } from '../types.ts'

type AfterAttackStep = Extract<ResolutionStep, { kind: typeof RESOLUTION_STEP.AFTER_ATTACK }>

export function canAttackMinion(state: BattleState, unit: BattleUnit) {
  if (unit.health <= 0 || unit.attack <= 0 || unit.statuses?.[STATUS.COOLING]) return false

  return unit.summonedTurn !== state.turn || unit.attackReady === true ||
    unit.tags.includes(COMBAT_TAGS.CHARGE) || unit.tags.includes(COMBAT_TAGS.RUSH)
}

export function attackActions(state: BattleState, owner: PlayerIndex): BattleAction[] {
  const defender = opponent(owner)
  const canTargetHero = heroCanBeAttacked(state, defender)
  const enemies = state.players[defender].board.filter((unit): unit is BattleUnit => unit !== null && unit.health > 0)
  const visible = enemies.filter(unit => !unit.tags.includes(COMBAT_TAGS.STEALTH))
  const visibleTaunts = visible.filter(hasActiveTaunt)
  const actions: BattleAction[] = []

  for (const unit of state.players[owner].board) {
    if (!unit || unit.attacked || !canAttackMinion(state, unit)) continue

    const fresh = unit.summonedTurn === state.turn
    const charge = unit.tags.includes(COMBAT_TAGS.CHARGE)
    const linked = enemies.filter(enemy => unit.links?.includes(enemy.instanceId))
    const card = battleCards(state).get(unit.cardId)
    const targetable = card?.ignoresStealth ? enemies : visible
    const taunts = card?.ignoresStealth ? targetable.filter(hasActiveTaunt) : visibleTaunts
    const mustAttackTaunt = taunts.length > 0 && !card?.ignoresTaunt
    const defenders = linked.length ? linked : mustAttackTaunt ? taunts : targetable

    for (const defender of defenders) actions.push({ type: BATTLE_ACTION.ATTACK, attackerId: unit.instanceId, target: defender.instanceId })
    if (canTargetHero && !linked.length && !mustAttackTaunt && (!fresh || charge || (!unit.tags.includes(COMBAT_TAGS.RUSH) && unit.attackReady))) {
      actions.push({ type: BATTLE_ACTION.ATTACK, attackerId: unit.instanceId, target: HERO_TARGET })
    }
  }

  return actions
}

function beatAfterAttack(state: BattleState, owner: PlayerIndex, attacker: BattleUnit) {
  const player = state.players[owner]
  const facing = unitAtSlot(state.players[opponent(owner)].board, player.board.indexOf(attacker))

  if (!attacker.tags.includes(HEART.TAG) || !facing) return

  const limit = (player.statuses[STATUS.TECHNOLOGY]?.stacks ?? 0) >= MECHANICS.BEAT_TECHNOLOGY ? MECHANICS.UPGRADED_BEAT_USES : MECHANICS.BEAT_USES

  for (const beat of player.board) {
    if (beat?.cardId !== HEART.BEAT || !inFormation(state, owner, beat)) continue

    if (beat.beatTurn !== state.turn) {
      beat.beatTurn = state.turn
      beat.beatUses = 0
    }
    if ((beat.beatUses ?? 0) >= limit) continue

    beat.beatUses = (beat.beatUses ?? 0) + 1
    dealDamage(state, owner, beat.instanceId, facing.instanceId, MECHANICS.BEAT_DAMAGE)
  }
}

export function resolveAttack(state: BattleState, owner: PlayerIndex, attackerId: number, target: AttackTarget, defenderOwner = opponent(owner)) {
  const player = state.players[owner]
  const attacker = player.board.find(unit => unit?.instanceId === attackerId)!
  const card = battleCards(state).get(attacker.cardId)!
  const comboBonus = player.stats[STAT.TURN_ATTACKS] ? card.comboAttackBonus ?? 0 : 0
  const defender = state.players[defenderOwner].board.find(unit => unit?.instanceId === target)

  revealUnit(state, owner, attacker)
  if (defender) revealUnit(state, defenderOwner, defender)

  const victim = defender ? cardSubject(defenderOwner, defender) : heroSubject(state, defenderOwner)

  recordBattleEvent(state, owner, { kind: BATTLE_EVENT.ATTACK, attackerId, attackPower: attacker.attack + comboBonus, target, cardId: card.id, defenderId: defender?.cardId }, { targets: [victim] })
  addStat(player, STAT.ATTACKS)
  addStat(player, STAT.TURN_ATTACKS)
  attacker.attacked = true
  loseTag(attacker, COMBAT_TAGS.STEALTH, { keepAura: true })

  if (defender) queueTrigger(state, defenderOwner, defender, TRIGGER.ATTACK_TARGETED, { eventSourceId: attackerId })
  state.actionSteps.unshift({ kind: RESOLUTION_STEP.COMBAT_DAMAGE, owner, attackerId, target, comboBonus, defenderOwner })
}

export function heroAttackVictoryProgress(state: BattleState, unit: BattleUnit) {
  for (const weapon of unit.equipment ?? []) {
    const goal = battleCards(state).get(weapon.cardId)?.heroAttackWinGoal

    if (!goal) continue

    const nextCount = (weapon.heroAttackCount ?? 0) + 1

    return { weapon, nextCount, winsOnNextAttack: nextCount >= goal }
  }
}

function dealAttackDamage(state: BattleState, owner: PlayerIndex, attackerId: number, target: BattleUnit, amount: number) {
  const dealt = dealDamage(state, owner, attackerId, target.instanceId, amount, DAMAGE_KIND.COMBAT)

  if (dealt > 0 && target.health <= 0 && target.lastDamagedBy) target.lastDamagedBy.lethalAttack = true

  return dealt
}

function cleaveDamage(state: BattleState, owner: PlayerIndex, attacker: BattleUnit, defenderBoard: (BattleUnit | null)[],
  defender: BattleUnit, amount: number) {
  if (!attacker.tags.includes(COMBAT_TAGS.CLEAVE) || defender.occupiesWholeBoard) return 0

  const slot = defenderBoard.indexOf(defender)
  const neighbors = [defenderBoard[slot - 1], defenderBoard[slot + 1]]
  let dealt = 0

  for (const unit of neighbors) {
    if (unit && unit !== attacker) dealt += dealAttackDamage(state, owner, attacker.instanceId, unit, amount)
  }

  return dealt
}

export function resolveCombatDamage(state: BattleState, owner: PlayerIndex, attackerId: number, target: AttackTarget, comboBonus: number, defenderOwner = opponent(owner)) {
  const attacker = state.players[owner].board.find(unit => unit?.instanceId === attackerId)
  const defenderBoard = state.players[defenderOwner].board
  const defender = defenderBoard.find(unit => unit?.instanceId === target)

  if (!attacker || attacker.health <= 0 || (target !== HERO_TARGET && (!defender || defender.health <= 0))) return

  const retaliation = defender?.attack ?? 0
  const attack = attacker.attack + comboBonus
  const dealt = defender ? dealAttackDamage(state, owner, attackerId, defender, attack)
    : dealDamage(state, owner, attackerId, target, attack, DAMAGE_KIND.COMBAT)
  const adjacentDamage = defender ? cleaveDamage(state, owner, attacker, defenderBoard, defender, attack) : 0

  if (attacker.tags.includes(COMBAT_TAGS.LIFESTEAL)) healHero(state, owner, dealt + adjacentDamage, cardSubject(owner, attacker))
  if (defender && !attacker.tags.includes(COMBAT_TAGS.OVERWHELM)) {
    dealDamage(state, defenderOwner, defender.instanceId, attackerId, retaliation, DAMAGE_KIND.COMBAT)
  }
  const progress = target === HERO_TARGET ? heroAttackVictoryProgress(state, attacker) : undefined

  if (progress) progress.weapon.heroAttackCount = progress.nextCount
  beatAfterAttack(state, owner, attacker)
  state.actionSteps.unshift({ kind: RESOLUTION_STEP.DEATHS }, {
    kind: RESOLUTION_STEP.AFTER_ATTACK, owner, attackerId, attackerCardId: attacker.cardId, killed: false,
    defender: defender ? { owner: defenderOwner, instanceId: defender.instanceId, cardId: defender.cardId } : undefined,
  })

  if (progress?.winsOnNextAttack) {
    return { kind: RESOLUTION_STEP.VICTORY_REQUEST, owner, cardId: progress.weapon.cardId } as const
  }
}

export function afterAttack(state: BattleState, { owner, attackerId, attackerCardId, killed, defender }: AfterAttackStep) {
  const attacker = state.players[owner].board.find(unit => unit?.instanceId === attackerId)
  const rose = attacker?.equipment?.find(entry => battleCards(state).get(entry.cardId)?.extraAttackOnCombatKill)

  if (attacker && attacker.health > 0) {
    for (const bonus of activePositionBonuses(state, owner, attacker)) {
      if (bonus.afterAttackTag) grantTag(attacker, bonus.afterAttackTag)
    }
    if (killed && rose && rose.extraAttackTurn !== state.turn) {
      rose.extraAttackTurn = state.turn
      attacker.attacked = false
      attacker.attackReady = true
      grantTag(attacker, COMBAT_TAGS.STEALTH)
    }
    if (defender) queueTrigger(state, owner, attacker, TRIGGER.COMBAT_SURVIVED, { eventSourceId: defender.instanceId })
  }

  if (!defender) return

  const survivingDefender = state.players[defender.owner].board.find(unit => unit?.instanceId === defender.instanceId)
  const context = { eventSourceId: attackerId }

  queueTrigger(state, defender.owner, defender, TRIGGER.ATTACK_RESOLVED, context)
  if (survivingDefender && survivingDefender.health > 0) {
    queueTrigger(state, defender.owner, survivingDefender, TRIGGER.COMBAT_SURVIVED, context)
    queueTrigger(state, defender.owner, survivingDefender, TRIGGER.ATTACK_SURVIVED, context)
  }
  queueTrigger(state, owner, { instanceId: attackerId, cardId: attackerCardId }, TRIGGER.COMBAT_RESOLVED, { eventSourceId: defender.instanceId })
  queueTrigger(state, defender.owner, defender, TRIGGER.COMBAT_RESOLVED, context)
}
