import { cardsById } from '../../../data/cards/index.ts'
import type { CardEffect } from '../../cards/definition.ts'
import { randomIndex } from '../random.ts'
import { matchesCard } from '../resolution/conditions.ts'
import { addAdjustedCards } from './createAdjustedCard.ts'
import type { EffectHandler } from './types.ts'

function candidates(effect: CardEffect) {
  return [...cardsById.values()].filter(card => matchesCard(card, effect.filter ?? { collectible: true }))
    .map(card => card.id).sort()
}

export const createRandomCard: EffectHandler = {
  canPlay: (_state, _owner, effect) => candidates(effect).length > 0,
  apply(context) {
    const { effect, state, owner } = context
    const pool = candidates(effect)

    if (!pool.length) return
    for (let i = 0; i < (effect.amount ?? 1); i++) {
      const cardId = pool[randomIndex(state, pool.length)]

      addAdjustedCards(state, owner, { ...effect, amount: 1 }, cardId)
    }
  },
}
