import { CARD_ZONE } from '../../../../constants/cards/effects.ts'
import { battleCards } from '../../cards/cardCatalog.ts'
import { matchesCard } from '../../resolution/conditions.ts'
import type { EffectHandler } from '../types.ts'

export const transformZoneCards: EffectHandler = {
  apply(context) {
    const { state, owner, effect } = context
    const player = state.players[owner]

    for (const zone of effect.fromZones ?? []) {
      if (zone !== CARD_ZONE.HAND && zone !== CARD_ZONE.DECK) throw new Error(`Unsupported transform zone '${zone}'`)

      player[zone] = player[zone].map(entry => matchesCard(battleCards(state).get(entry.cardId)!, effect.filter)
        ? { instanceId: entry.instanceId, cardId: effect.toCardId! } : entry)
    }
  },
}
