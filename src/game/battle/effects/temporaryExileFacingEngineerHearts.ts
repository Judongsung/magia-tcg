import { opponent } from '../players.ts'
import { EFFECT, CARD_ZONE } from '../../../constants/cards/effects.ts'
import { COMBAT_TAGS } from '../../../constants/battle/rules.ts'
import { HEART } from '../../../constants/battle/mechanics.ts'
import { moveCard } from '../board/zones.ts'
import { unitAtSlot } from '../board/board.ts'
import type { EffectHandler } from './types.ts'

export const temporaryExileFacingEngineerHearts: EffectHandler = {
  apply(context) {
    const { state, owner } = context
    const board = state.players[owner].board
    const enemies = state.players[opponent(owner)].board

    for (const [slot, unit] of board.entries()) {
      const enemy = unitAtSlot(enemies, slot)

      if (unit?.tags.includes(HEART.TAG) && enemy && !enemy.tags.includes(COMBAT_TAGS.IMMUNE)) {
        moveCard(state, owner, enemy.instanceId, { type: EFFECT.EXILE, to: CARD_ZONE.EXILE, temporaryExile: true })
      }
    }
  },
}
