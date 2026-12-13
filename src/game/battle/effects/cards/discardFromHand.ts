import { CHOICE_KIND } from '../../../../constants/battle/input.ts'
import { chooseMembers } from '../decision.ts'
import type { EffectHandler } from '../types.ts'

export const discardFromHand: EffectHandler = {
  apply(context) {
    const { state, owner } = context
    const player = state.players[owner]
    const picked = chooseMembers(context, player.hand.map(card => [card.instanceId]), 1, CHOICE_KIND.TARGET)

    if (!picked?.length) return

    const index = player.hand.findIndex(card => card.instanceId === picked[0])

    if (index >= 0) player.graveyard.push(...player.hand.splice(index, 1))
  },
}
