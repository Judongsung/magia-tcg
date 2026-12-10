import { effectOwner } from '../../players.ts'
import { designatedSlot } from '../../board/positions.ts'
import { battleCards } from '../../cards/cardCatalog.ts'
import { conditionsMet } from '../../resolution/conditions.ts'
import { BATTLE_ACTION } from '../../../../constants/battle/rules.ts'
import { PILES } from '../../board/zones.ts'
import { pendingSummonSlots, placeUnit, unitPlacementSlots } from '../../board/board.ts'
import { statBuffGain } from '../../values.ts'
import type { SummonTransform } from '../../../cards/definition.ts'
import type { BattleAction, BattleCard, BattleState, EffectResult, PlayerIndex, TriggerContext } from '../../types.ts'
import type { EffectHandler } from '../types.ts'

export const summon: EffectHandler = {
  canPlay(state, owner, effect) {
    const player = state.players[effectOwner(owner, effect.side)]

    return effect.optionalTarget === true || unitPlacementSlots(state, player, battleCards(state).get(effect.cardId!)!).length > 0
  },
  apply({ state, owner, effect }) {
    const boardOwner = effectOwner(owner, effect.side)
    const usedKeys = state.players[owner].usedSummonKeys
    const key = effect.oncePerGameKey

    const card = battleCards(state).get(effect.cardId!)!

    const fixed = designatedSlot(state, boardOwner, card.id)

    const slots = unitPlacementSlots(state, state.players[boardOwner], card)

    if (fixed !== undefined && !slots.includes(fixed)) return
    if (!effect.bypassAdmission && !conditionsMet(state, boardOwner, card.admissionConditions)) return
    if (!slots.length || (key && usedKeys.includes(key))) return

    if (key) usedKeys.push(key)
    state.pendingSummon = {
      controller: owner, boardOwner, cardId: effect.cardId!, remaining: effect.amount ?? 1,
      placedSlots: [], transform: effect.summonTransform,
    }
  },
}

export function resolveSummonTransform(state: BattleState, owner: PlayerIndex, transform: SummonTransform, context?: TriggerContext) {
  const source = transform.statBonus

  if (typeof source !== 'string') return transform
  const stats = context?.[source]

  return { ...transform, statBonus: stats && statBuffGain(state, owner, stats.attack, stats.health) }
}

export function summonPlacementActions(state: BattleState, owner: PlayerIndex): BattleAction[] {
  const pending = state.pendingSummon

  if (!pending || pending.controller !== owner) return []

  const player = state.players[pending.boardOwner]
  const slots = pendingSummonSlots(state, player, pending)

  return slots.map(slot => ({ type: BATTLE_ACTION.PLACE_SUMMON, slot }))
}

export function recordSummon(result: EffectResult | undefined, owner: PlayerIndex, entry: BattleCard) {
  if (result) (result.summonedUnits ??= []).push({ owner, cardId: entry.cardId, instanceId: entry.instanceId })
}

export function placeSummonedUnit(state: BattleState, slot: number) {
  const pending = state.pendingSummon

  if (!pending) throw new Error('No summon awaiting placement')

  const owner = pending.boardOwner
  const player = state.players[owner]
  const entry = pending.entry ?? { instanceId: state.nextInstanceId++, cardId: pending.cardId }

  if (pending.entry) {
    const from = PILES.find(pile => player[pile].some(card => card.instanceId === entry.instanceId))

    if (!from) throw new Error('Summoned card has left its source zone')
    player[from].splice(player[from].findIndex(card => card.instanceId === entry.instanceId), 1)
  }

  placeUnit(state, owner, slot, entry, pending.transform)
  recordSummon(pending.result, owner, entry)
  pending.placedSlots.push(slot)
  pending.remaining--

  if (pending.remaining > 0 && pendingSummonSlots(state, player, pending).length > 0) return

  const units = pending.placedSlots.sort((a, b) => a - b).map(index => player.board[index]!)

  state.pendingSummon = null

  return { owner, units }
}
