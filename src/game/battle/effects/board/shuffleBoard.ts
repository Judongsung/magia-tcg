import { effectOwner } from '../../players.ts'
import { updateBoardHookSlots } from '../../hooks.ts'
import { shuffle } from '../../random.ts'
import type { EffectHandler } from '../types.ts'

export const shuffleBoard: EffectHandler = {
  refreshAuras: true,
  apply({ state, owner, effect }) {
    const side = effectOwner(owner, effect.side)
    const board = state.players[side].board

    if (board.some(unit => unit?.occupiesWholeBoard) || board.every(unit => unit === null)) return

    shuffle(state, board)
    updateBoardHookSlots(state, side)
  },
}
