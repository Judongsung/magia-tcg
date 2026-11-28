import { BATTLE_ACTION } from '../../../constants/battle.ts'
import { EFFECT_TARGET } from '../../../constants/effects.ts'
import { emptySlots, placeUnit } from '../board.ts'
import type { BattleAction, BattleState, PlayerIndex } from '../types.ts'
import { hasOnlyFields, optionalCount } from './fields.ts'
import { effectOwner, supportsSide } from './targets.ts'
import type { EffectHandler } from './types.ts'

export const summon: EffectHandler = {
  onDeath: true,
  supports(effect, _supportsChild, supportsUnit) {
    return (effect.target === undefined || effect.target === EFFECT_TARGET.FRIENDLY_EMPTY_SLOT)
      && supportsSide(effect.side)
      && optionalCount(effect.amount, 1)
      && hasOnlyFields(effect, 'cardId', 'amount', 'target', 'targetKey', 'side', 'optionalTarget',
        'oncePerGameKey')
      && !!effect.cardId && supportsUnit(effect.cardId)
  },
  canPlay(state, owner, effect) {
    return effect.optionalTarget === true || emptySlots(state.players[effectOwner(owner, effect.side)]).length > 0
  },
  apply({ state, owner, effect }) {
    const boardOwner = effectOwner(owner, effect.side)
    const usedKeys = state.players[owner].usedSummonKeys
    const key = effect.oncePerGameKey

    if (!emptySlots(state.players[boardOwner]).length || (key && usedKeys.includes(key))) return

    if (key) usedKeys.push(key)
    state.pendingSummon = {
      controller: owner, boardOwner, cardId: effect.cardId!, remaining: effect.amount ?? 1,
      placedSlots: [],
    }
  },
}

export function summonPlacementActions(state: BattleState, owner: PlayerIndex): BattleAction[] {
  const pending = state.pendingSummon

  if (!pending || pending.controller !== owner) return []

  return emptySlots(state.players[pending.boardOwner]).map(slot => ({ type: BATTLE_ACTION.PLACE_SUMMON, slot }))
}

export function placeSummonedUnit(state: BattleState, slot: number) {
  const pending = state.pendingSummon

  if (!pending) throw new Error('No summon awaiting placement')

  const owner = pending.boardOwner
  const player = state.players[owner]
  const entry = { instanceId: state.nextInstanceId++, cardId: pending.cardId }

  placeUnit(state, owner, slot, entry)
  pending.placedSlots.push(slot)
  pending.remaining--

  if (pending.remaining > 0 && emptySlots(player).length > 0) return

  const units = pending.placedSlots.sort((a, b) => a - b).map(index => player.board[index]!)

  state.pendingSummon = null

  return { owner, units }
}
