import { discardHandCard } from '../../board/zones.ts'
import { CHOICE_KIND } from '../../../../constants/battle/input.ts'
import { chooseMembers } from '../decision.ts'
import type { EffectHandler } from '../types.ts'

export const discardFromHand: EffectHandler = {
  apply(context) {
    const { state, owner } = context
    const player = state.players[owner]
    const picked = chooseMembers(context, player.hand.map(card => [card.instanceId]), 1, CHOICE_KIND.DISCARD)

    if (picked?.length) discardHandCard(state, owner, picked[0])
  },
}
