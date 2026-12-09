import { boardPosition } from '../../board/positions.ts'
import type { EffectHandler } from '../types.ts'

export const effectAtSlot: EffectHandler = {
  apply({ state, owner, source, effect, path }) {
    const board = state.players[owner].board
    const slot = board.findIndex(unit => unit?.instanceId === source.instanceId)

    if (slot >= 0 && effect.effects && boardPosition(owner, slot, board.length) === effect.slot) {
      return { effects: effect.effects, path, selectTargets: true }
    }
  },
}
