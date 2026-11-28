import { opponent } from '../players.ts'
import { EFFECT, CARD_ZONE } from '../../../constants/effects.ts'
import { COMBAT_TAGS } from '../../../constants/battle.ts'
import { HEART } from '../../../constants/battleMechanics.ts'
import { moveCard } from '../zones.ts'
import type { EffectHandler } from './types.ts'

export const temporaryExileFacingEngineerHearts: EffectHandler = {
  apply(context) {
    const { state, owner } = context
    const board = state.players[owner].board
    const enemies = state.players[opponent(owner)].board

    for (const [slot, unit] of board.entries()) {
      const enemy = enemies[slot]

      if (unit?.tags.includes(HEART.TAG) && enemy && !enemy.tags.includes(COMBAT_TAGS.IMMUNE)) {
        moveCard(state, owner, enemy.instanceId, { type: EFFECT.EXILE, to: CARD_ZONE.EXILE, temporaryExile: true })
      }
    }
  },
}
