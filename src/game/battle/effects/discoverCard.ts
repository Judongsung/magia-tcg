import { EFFECT } from '../../../constants/effects.ts'
import { createCard } from './createCard.ts'
import type { EffectHandler } from './types.ts'

export const discoverCard: EffectHandler = {
  apply(context) {
    const { choices, path } = context
    const picked = choices[path]

    if (typeof picked !== 'string') throw new Error('Invalid discovery selection')

    createCard.apply({ ...context, effect: { type: EFFECT.CREATE_CARD, cardId: picked, zone: 'hand' } })
  },
}
