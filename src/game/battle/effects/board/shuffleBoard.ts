import { effectOwner } from '../../players.ts'
import { updateBoardHookSlots } from '../../hooks.ts'
import { canReceiveEffect } from '../../board/board.ts'
import { shuffle } from '../../random.ts'
import type { EffectHandler } from '../types.ts'

export const shuffleBoard: EffectHandler = {
  refreshAuras: true,
  apply({ state, owner, effect }) {
    const side = effectOwner(owner, effect.side)
    const board = state.players[side].board

    if (board.some(unit => unit?.occupiesWholeBoard) || board.every(unit => unit === null)) return

    const slots = board.flatMap((unit, slot) => !unit || canReceiveEffect(unit, effect) ? [slot] : [])
    const movable = slots.map(slot => board[slot])

    shuffle(state, movable)
    slots.forEach((slot, index) => { board[slot] = movable[index] })
    updateBoardHookSlots(state, side)
  },
}
