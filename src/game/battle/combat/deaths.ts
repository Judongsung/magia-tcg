import { effectSource } from '../board/statModifiers.ts'
import { setUnitHealth } from '../board/unitHealth.ts'
import { opponent } from '../players.ts'
import { revealUnit } from '../board/concealment.ts'
import { deathDestination, friendlyDeathReactions } from '../hooks.ts'
import { BATTLE_EVENT, RESOLUTION_STEP } from '../../../constants/battle/events.ts'
import { BATTLE_RULES } from '../../../constants/battle/rules.ts'
import { STAT } from '../../../constants/battle/stats.ts'
import { MECHANICS, STATUS } from '../../../constants/battle/mechanics.ts'
import { TRIGGER, CARD_ZONE } from '../../../constants/cards/effects.ts'
import { battleCards } from '../cards/cardCatalog.ts'
import { refreshAuras } from '../board/auras.ts'
import { addStat } from '../resolution/conditions.ts'
import { queueTrigger } from '../resolution/events.ts'
import { cardSubject, historySubject, recordBattleEvent } from '../history.ts'
import type { BattleState, BattleUnit, PlayerIndex } from '../types.ts'
import { detach, leaveBoard } from '../board/zones.ts'
import { canLeaveBoardByEffect } from '../board/board.ts'

export function markUnitForDeath(unit: BattleUnit, source?: BattleUnit['lastDamagedBy']) {
  if (!canLeaveBoardByEffect(unit)) return false

  setUnitHealth(unit, 0)
  if (source) unit.lastDamagedBy = source
  else delete unit.lastDamagedBy

  return true
}

function exileControllerOnDeath(state: BattleState, owner: PlayerIndex, unit: BattleUnit) {
  const card = battleCards(state).get(unit.cardId)!
  const cause = unit.lastDamagedBy

  if (card.evolvesOnDeathTo) return
  if (cause?.exileOnDeath) return cause.owner

  return deathDestination(state, unit.instanceId) === CARD_ZONE.EXILE ? owner : undefined
}

export function collectDeaths(state: BattleState) {
  for (const owner of [state.active, opponent(state.active)]) {
    for (const unit of state.players[owner].board) {
      if (!unit || unit.health > 0) continue

      const armor = unit.equipment?.find(entry => battleCards(state).get(entry.cardId)?.preventLethalOnce)

      if (!armor) continue

      detach(state, owner, unit, armor)
      refreshAuras(state)
      setUnitHealth(unit, MECHANICS.LETHAL_SURVIVAL_HEALTH)
      delete unit.lastDamagedBy
    }
  }

  const dead = [state.active, opponent(state.active)].flatMap(owner => state.players[owner].board
    .flatMap((unit, slot) => unit && unit.health <= 0 ? [{ owner, slot, unit, exileController: exileControllerOnDeath(state, owner, unit) }] : []))

  if (!dead.length) return dead

  const reactions = friendlyDeathReactions(state, dead)

  for (const { owner, slot, unit, exileController } of dead) {
    const player = state.players[owner]
    const card = battleCards(state).get(unit.cardId)!
    revealUnit(state, owner, unit)

    const entry = leaveBoard(state, owner, slot)

    const damage = unit.lastDamagedBy
    const source = damage && historySubject(state, damage.owner, damage.instanceId)
    const targets = [cardSubject(owner, unit)]

    recordBattleEvent(state, owner, { kind: BATTLE_EVENT.DEATH, cardId: card.id }, { source, targets })
    addStat(player, STAT.TURN_FRIENDLY_DEATHS)
    if (card.evolvesOnDeathTo) {
      const pile = player.hand.length < BATTLE_RULES.HAND_LIMIT ? player.hand : player.exile

      pile.push({ instanceId: entry.instanceId, cardId: card.evolvesOnDeathTo })
    } else if (exileController !== undefined) {
      player.exile.push(entry)
      addStat(state.players[exileController], STAT.EXILES)
      recordBattleEvent(state, owner, { kind: BATTLE_EVENT.EXILE }, { targets })
    } else player.graveyard.push(entry)

    if (unit.lastDamagedBy && unit.lastDamagedBy.owner !== owner) addStat(state.players[unit.lastDamagedBy.owner], STAT.KILLS)
    if (card.heavyMachineArmorReserveOnDeath) {
      player.armorReserve ??= []
      player.armorReserve.push({ attack: 0, health: card.heavyMachineArmorReserveOnDeath,
        source: effectSource(owner, unit, STAT.ARMOR_RESERVE) })
    }
  }
  refreshAuras(state)
  state.events.push(...reactions)

  for (const { owner, unit, exileController } of dead) {
    const poison = unit.statuses?.[STATUS.POISON]?.stacks
    const explosive = unit.statuses?.[STATUS.EXPLOSIVE]
    const damage = unit.lastDamagedBy

    if (poison && explosive) state.events.push({ kind: RESOLUTION_STEP.BLAST, owner, amount: poison, applier: explosive.applier,
      damageSource: historySubject(state, explosive.applier, explosive.sourceId) })
    queueTrigger(state, owner, unit, TRIGGER.DEATH)
    if (damage?.lethalAttack) {
      const attack = state.actionSteps.find(step => step.kind === RESOLUTION_STEP.AFTER_ATTACK
        && step.attackerId === damage.instanceId && step.defender?.instanceId === unit.instanceId)

      if (attack?.kind === RESOLUTION_STEP.AFTER_ATTACK && attack.owner !== owner) attack.killed = true
      queueTrigger(state, owner, unit, TRIGGER.KILLED_BY_ATTACK, { eventSourceId: damage.instanceId })
    }
    if (damage?.lethalCombat || damage?.lethalAttack) {
      queueTrigger(state, owner, unit, TRIGGER.COMBAT_DEATH, { eventSourceId: damage.instanceId })
    }
    if (exileController !== undefined) queueTrigger(state, owner, unit, TRIGGER.EXILE)
  }
  state.events.push({ kind: RESOLUTION_STEP.DEATHS })

  return dead
}
