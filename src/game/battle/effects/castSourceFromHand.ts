import { CARD_TYPES } from '../../../constants/cards/definition.ts'
import { cardsById } from '../../../data/cards/index.ts'
import { effectiveCardCost } from '../cardCost.ts'
import { automaticSelection } from '../resolution/autoChoice.ts'
import { planCardPlay, supportsCard } from '../resolution/effectPlan.ts'
import { playEntry } from '../resolution/play.ts'
import type { EffectHandler } from './types.ts'

export const castSourceFromHand: EffectHandler = {
  apply({ state, owner, source }) {
    if (state.active !== owner) return

    const player = state.players[owner]
    const entry = player.hand.find(card => card.instanceId === source.instanceId)
    const card = entry && cardsById.get(entry.cardId)

    if (!entry || card?.type !== CARD_TYPES.SPELL || effectiveCardCost(entry, card, state, owner) > player.mana) return
    if (!supportsCard(card)) return

    const { plans } = planCardPlay(state, owner, card, entry.instanceId, true)

    if (!plans) return
    playEntry(state, owner, entry, automaticSelection(state, plans))
  },
}
