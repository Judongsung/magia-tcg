import { CHOICE_KIND } from '../../../../constants/battle/input.ts'
import { EFFECT, CARD_ZONE } from '../../../../constants/cards/effects.ts'
import { MECHANICS } from '../../../../constants/battle/mechanics.ts'
import { officialCards } from '../../../../catalog/cards/index.ts'
import type { CardDefinition, CardEffect } from '../../../cards/definition.ts'
import { matchesCard } from '../../resolution/conditions.ts'
import { randomIndex } from '../../random.ts'
import { effectDecision } from '../decision.ts'
import { createCard } from '../creation/createCard.ts'
import type { EffectHandler } from '../types.ts'

export function eligibleDiscovery(card: CardDefinition, effect: CardEffect) {
  return card.collectible !== false && (!effect.cardIds || effect.cardIds.includes(card.id)) && matchesCard(card, effect.filter)
}

export const discoverCard: EffectHandler = {
  canPlay(_state, _owner, effect) {
    return (effect.offerCount ?? MECHANICS.DISCOVER_COUNT) > 0 && officialCards.some(card => eligibleDiscovery(card, effect))
  },
  apply(context) {
    const { choices, effect, path, state } = context
    let picked: string | number | undefined = choices[path]

    if (picked === undefined) {
      const pool = officialCards.filter(card => eligibleDiscovery(card, effect))
        .sort((a, b) => (a.discoveryOrder ?? Infinity) - (b.discoveryOrder ?? Infinity))
      const offers: string[] = []

      while (pool.length && offers.length < (effect.offerCount ?? MECHANICS.DISCOVER_COUNT)) {
        offers.push(pool.splice(randomIndex(state, pool.length), 1)[0].id)
      }

      picked = effectDecision(context, path, offers, CHOICE_KIND.CARD)
      if (picked === undefined) return
    }

    if (typeof picked !== 'string') throw new Error('Invalid discovery selection')

    createCard.apply({ ...context, effect: { type: EFFECT.CREATE_CARD, cardId: picked, zone: CARD_ZONE.HAND } })
  },
}
