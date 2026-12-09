
import type { EffectHandler } from '../types.ts'

export const consumeSourceCard: EffectHandler = {
  apply({ state, owner, source }) {
    const player = state.players[owner]

    player.graveyard = player.graveyard.filter(entry => entry.instanceId !== source.instanceId)
  },
}
