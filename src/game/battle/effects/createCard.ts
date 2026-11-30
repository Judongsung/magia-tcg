import { effectOwner } from '../players.ts'
import { CARD_ZONE } from '../../../constants/cards/effects.ts'
import { BATTLE_RULES } from '../../../constants/battle/rules.ts'
import { applyCardCostAdjustment } from '../cardCost.ts'
import { shuffle } from '../random.ts'
import type { EffectHandler } from './types.ts'

export const createCard: EffectHandler = {
  apply({ state, owner, effect }) {
    const player = state.players[effectOwner(owner, effect.side)]

    for (let i = 0; i < (effect.amount ?? 1); i++) {
      const entry = { cardId: effect.cardId!, instanceId: state.nextInstanceId++ }

      applyCardCostAdjustment(entry, effect)
      if (effect.zone === CARD_ZONE.DECK) {
        player.deck.push(entry)
        if (effect.shuffle) shuffle(state, player.deck)
      } else if (effect.zone === CARD_ZONE.HAND) {
        const pile = player.hand.length < BATTLE_RULES.HAND_LIMIT ? player.hand : player.graveyard

        pile.push(entry)
      } else throw new Error(`Unsupported creation zone '${effect.zone}'`)
    }
  },
}
