import { BATTLE_RULES } from '../../../constants/battle.ts'
import { CARD_ZONE } from '../../../constants/effects.ts'
import { cardsById } from '../../../data/cards/index.ts'
import { applyCardDiscount } from '../cardCost.ts'
import { effectOwner, supportsSide } from './targets.ts'
import { hasOnlyFields, optionalCount } from './fields.ts'
import type { EffectHandler } from './types.ts'

export const createCard: EffectHandler = {
  onDeath: true,
  supports(effect) {
    return effect.zone === CARD_ZONE.HAND && cardsById.has(effect.cardId ?? '')
      && supportsSide(effect.side)
      && optionalCount(effect.amount, 1) && optionalCount(effect.costReduction) && optionalCount(effect.minimumCost)
      && hasOnlyFields(effect, 'cardId', 'side', 'zone', 'amount', 'costReduction', 'minimumCost')
  },
  apply({ state, owner, effect }) {
    const recipient = state.players[effectOwner(owner, effect.side)]
    const count = effect.amount ?? 1

    for (let copy = 0; copy < count; copy++) {
      const entry = { instanceId: state.nextInstanceId++, cardId: effect.cardId! }
      const destination = recipient.hand.length < BATTLE_RULES.handLimit ? recipient.hand : recipient.graveyard

      applyCardDiscount(entry, effect)
      destination.push(entry)
    }
  },
}
