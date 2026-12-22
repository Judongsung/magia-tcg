import { battleCards } from '../../cards/cardCatalog.ts'
import type { BattleState } from '../../types.ts'
import type { CardDefinition, CardEffect } from '../../../cards/definition.ts'
import { randomIndex } from '../../random.ts'
import { matchesCard } from '../../resolution/conditions.ts'
import { addAdjustedCards } from './createAdjustedCard.ts'
import type { EffectHandler } from '../types.ts'

export function eligibleRandomCard(card: CardDefinition, effect: CardEffect) {
  return matchesCard(card, effect.filter ?? { collectible: true })
}

function candidates(state: BattleState, effect: CardEffect) {
  return [...battleCards(state).values()].filter(card => eligibleRandomCard(card, effect))
    .map(card => card.id).sort()
}

export const createRandomCard: EffectHandler = {
  canPlay: (state, _owner, effect) => candidates(state, effect).length > 0,
  apply(context) {
    const { effect, state } = context
    const pool = candidates(state, effect)

    if (!pool.length) return
    addAdjustedCards(context, () => pool[randomIndex(state, pool.length)])
  },
}
