import { designatedSlot } from './positions.ts'
import { RESOLUTION_STEP, BATTLE_EVENT } from '../../../constants/battle/events.ts'
import { CARD_TYPES } from '../../../constants/cards/definition.ts'
import { deactivateAbilities, exileReturnBlocked } from '../hooks.ts'
import { BATTLE_RULES, PLAYER_INDICES } from '../../../constants/battle/rules.ts'
import { MECHANICS } from '../../../constants/battle/mechanics.ts'
import { STAT } from '../../../constants/battle/stats.ts'
import { cardSubject, historySubject, recordBattleEvent } from '../history.ts'
import { CARD_ZONE, EFFECT, TRIGGER } from '../../../constants/cards/effects.ts'
import { battleCards } from '../cards/cardCatalog.ts'
import type { CardEffect } from '../../cards/definition.ts'
import { applyCardCostAdjustment } from '../cards/cardCost.ts'
import { refreshAuras } from './auras.ts'
import { canLeaveBoardByEffect, canReplaceUnit, emptySlots, placeUnit, unitPlacementSlots, usesWholeBoard } from './board.ts'
import { queueTrigger } from '../resolution/events.ts'
import { addStat, conditionsMet } from '../resolution/conditions.ts'
import type { BattleCard, BattleState, EffectResult, BattleUnit, PlayerIndex } from '../types.ts'


export const PILES = [CARD_ZONE.HAND, CARD_ZONE.DECK, CARD_ZONE.GRAVEYARD, CARD_ZONE.EXILE] as const
export type Pile = (typeof PILES)[number]

export function pileName(name: string): name is Pile {
  return PILES.some(pile => pile === name)
}

const DISCARD_TO_GRAVEYARD = { type: EFFECT.MOVE_CARD, to: CARD_ZONE.GRAVEYARD }

export function clearHandEffects(entry: BattleCard) {
  delete entry.discardAtTurnEnd
  delete entry.handCostReduction
}

export function discardHandCard(state: BattleState, owner: PlayerIndex, instanceId: number) {
  if (!state.players[owner].hand.some(entry => entry.instanceId === instanceId)) return false

  return moveCard(state, owner, instanceId, DISCARD_TO_GRAVEYARD)
}

export function detach(state: BattleState, owner: PlayerIndex, host: BattleUnit, entry: BattleCard, discard = true) {
  deactivateAbilities(state, entry.instanceId)
  host.equipment = host.equipment?.filter(card => card.instanceId !== entry.instanceId)
  delete entry.statModifiers
  if (discard) state.players[owner].graveyard.push(entry)
  state.events.push({ kind: RESOLUTION_STEP.TRIGGER, owner, source: entry, trigger: TRIGGER.UNEQUIP, context: { hostId: host.instanceId } })
}

export function leaveBoard(state: BattleState, owner: PlayerIndex, slot: number) {
  const player = state.players[owner]
  const unit = player.board[slot]!

  const rampage = state.actionSteps.findIndex(step => step.kind === RESOLUTION_STEP.RAMPAGE_ATTACK && step.attackerId === unit.instanceId)

  deactivateAbilities(state, unit.instanceId)
  player.board[slot] = null
  if (rampage >= 0) state.actionSteps.splice(rampage, 1)
  if (unit.links?.length) {
    const targets = unit.links.map(id => historySubject(state, owner, id)).filter(subject => subject !== undefined)

    recordBattleEvent(state, owner, { kind: BATTLE_EVENT.DISCONNECT }, { source: cardSubject(owner, unit), targets })
  }
  for (const other of state.players.flatMap(side => side.board)) {
    if (other?.links?.includes(unit.instanceId)) other.links = other.links.filter(id => id !== unit.instanceId)
    if (other?.attackProtectorId === unit.instanceId) delete other.attackProtectorId
  }
  for (const entry of unit.equipment ?? []) detach(state, owner, unit, entry)

  const card: BattleCard = { cardId: unit.cardId, instanceId: unit.instanceId }

  if (unit.statuses && Object.keys(unit.statuses).length) card.statuses = structuredClone(unit.statuses)

  return card
}

export function moveCard(state: BattleState, controller: PlayerIndex, id: number | string, effect: CardEffect, result?: EffectResult) {
  for (const owner of PLAYER_INDICES) {
    const player = state.players[owner]
    const slot = player.board.findIndex(unit => unit?.instanceId === id)
    const host = player.board.find(unit => unit?.equipment?.some(entry => entry.instanceId === id))
    const from = PILES.find(zone => player[zone].some(entry => entry.instanceId === id))
    const unit = player.board[slot]
    const entry = unit ?? host?.equipment?.find(card => card.instanceId === id) ?? (from && player[from].find(card => card.instanceId === id))

    if (!entry) continue
    if (unit && !canLeaveBoardByEffect(unit)) return false
    if (from === effect.to || (from === CARD_ZONE.EXILE && !effect.allowExileRecovery)) return false
    if (effect.to === CARD_ZONE.HAND && player.hand.length >= BATTLE_RULES.HAND_LIMIT) return false

    const card = battleCards(state).get(entry.cardId)!

    if (effect.to === CARD_ZONE.BOARD) {
      const fixed = designatedSlot(state, owner, card.id)
      const open = unitPlacementSlots(state, player, card)
      const replace = effect.replaceIfBoardFull === true && !usesWholeBoard(card) && !emptySlots(state, player).length

      if (card.type !== CARD_TYPES.UNIT || (!replace && !open.length) || !conditionsMet(state, owner, card.admissionConditions)) return false
      if (fixed !== undefined && !open.includes(fixed)) return false
      if (replace && !player.board.some(existing => existing && canReplaceUnit(existing, entry.cardId))) return false

      applyCardCostAdjustment(entry, effect)
      state.pendingSummon = { controller, boardOwner: owner, cardId: card.id, remaining: 1, placedSlots: [],
        entry, transform: effect.summonTransform, replace, ...(effect.autoPlace && { autoPlace: true }) }

      return true
    }
    if (!effect.to || !pileName(effect.to)) throw new Error(`Invalid destination '${effect.to}'`)

    let moved = entry

    if (slot >= 0) moved = leaveBoard(state, owner, slot)
    else if (host) detach(state, owner, host, entry, false)
    else if (from) player[from].splice(player[from].indexOf(entry), 1)

    clearHandEffects(moved)
    delete moved.returnTurn
    applyCardCostAdjustment(moved, effect)
    if (effect.nextUseCostReduction) moved.nextUseCostReduction = Math.max(moved.nextUseCostReduction ?? 0, effect.nextUseCostReduction)
    if (effect.nextUseMinimumCost) moved.nextUseMinimumCost = Math.max(moved.nextUseMinimumCost ?? 0, effect.nextUseMinimumCost)
    if (effect.to === CARD_ZONE.EXILE) {
      if (effect.temporaryExile) {
        moved.returnTurn = state.turn + MECHANICS.TEMPORARY_EXILE_TURNS
        moved.lastSlot = slot
      }
      addStat(state.players[controller], STAT.EXILES)
      recordBattleEvent(state, owner, { kind: BATTLE_EVENT.EXILE }, { targets: [cardSubject(owner, entry)] })
      state.events.push({ kind: RESOLUTION_STEP.TRIGGER, owner, source: moved, trigger: TRIGGER.EXILE })
    }
    if (effect.to === CARD_ZONE.HAND && effect.discardAtTurnEnd) moved.discardAtTurnEnd = true
    player[effect.to].push(moved)
    if (from === CARD_ZONE.HAND && effect.to === CARD_ZONE.GRAVEYARD) {
      addStat(player, STAT.DISCARDS)
      recordBattleEvent(state, owner, { kind: BATTLE_EVENT.DISCARD, cardId: moved.cardId, instanceId: moved.instanceId },
        { targets: [cardSubject(owner, moved)] })
      queueTrigger(state, owner, moved, TRIGGER.DISCARD)
      for (const held of player.hand) queueTrigger(state, owner, held, TRIGGER.DISCARD_WHILE_HELD, { eventSourceId: moved.instanceId })
    }
    if (result) (result.movedCards ??= []).push({ owner, cardId: moved.cardId, instanceId: moved.instanceId })
    refreshAuras(state)

    return true
  }

  return false
}

export function returnExiles(state: BattleState, owner: PlayerIndex) {
  const player = state.players[owner]
  let returned = false

  for (const entry of [...player.exile]) {
    if (entry.returnTurn === undefined || entry.returnTurn > state.turn) continue

    // A blocked return consumes the reservation just like a full board.
    delete entry.returnTurn
    if (exileReturnBlocked(state, owner)) continue

    const card = battleCards(state).get(entry.cardId)!
    const slots = unitPlacementSlots(state, player, card)
    const original = entry.lastSlot ?? 0
    const slot = slots.sort((a, b) => Math.abs(a - original) - Math.abs(b - original) || a - b)[0]

    if (slot === undefined) continue

    player.exile.splice(player.exile.indexOf(entry), 1)
    placeUnit(state, owner, slot, entry, undefined, false)

    const unit = player.board[slot]!

    unit.summonedTurn = state.turn - 1
    if (!card.skipEnterOnExileReturn) queueTrigger(state, owner, unit, TRIGGER.ENTER)
    returned = true
  }
  refreshAuras(state)

  return returned
}
