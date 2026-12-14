import { BATTLE_EVENT } from '../../../../constants/battle/events.ts'
import { drawCards } from '../../turn/drawCards.ts'
import type { EffectHandler } from '../types.ts'

export const draw: EffectHandler = {
  apply({ state, owner, effect, result, capture }) {
    drawCards(state, owner, effect.amount!, result, capture)
    if (!effect.discardAtTurnEnd) return

    for (const draw of result.draws ?? []) {
      if (draw.kind !== BATTLE_EVENT.DRAW) continue
      const entry = state.players[owner].hand.find(card => card.instanceId === draw.instanceId)

      if (entry) entry.discardAtTurnEnd = true
    }
  },
}
