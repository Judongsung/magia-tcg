import { CHOICE_KIND } from '../../../../constants/battle/input.ts'
import { CHOICE_SUFFIX } from '../../../../constants/cards/effects.ts'
import { effectDecision } from '../decision.ts'
import type { EffectHandler } from '../types.ts'

export const discardFromHand: EffectHandler = {
  apply(context) {
    const { state, owner } = context
    const player = state.players[owner]
    const picked = effectDecision(context, context.path + CHOICE_SUFFIX.DISCARD, player.hand.map(card => card.instanceId), CHOICE_KIND.TARGET)

    if (picked === undefined) return

    const index = player.hand.findIndex(card => card.instanceId === picked)

    if (index >= 0) player.graveyard.push(...player.hand.splice(index, 1))
  },
}
