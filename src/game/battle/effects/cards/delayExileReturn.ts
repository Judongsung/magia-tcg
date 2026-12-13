import { CARD_TYPES } from '../../../../constants/cards/definition.ts'
import { battleCards } from '../../cards/cardCatalog.ts'
import { effectOwner } from '../../players.ts'
import type { EffectHandler } from '../types.ts'

export const delayExileReturn: EffectHandler = {
  apply({ state, owner, effect, result }) {
    const player = state.players[effectOwner(owner, effect.side)]
    const cards = battleCards(state)

    result.delayedReturnCount = 0
    for (const entry of player.exile) {
      if (entry.returnTurn === undefined || cards.get(entry.cardId)?.type !== CARD_TYPES.UNIT) continue

      entry.returnTurn += effect.duration!
      result.delayedReturnCount++
    }
  },
}
