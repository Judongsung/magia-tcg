import { RESOLUTION_STEP } from '../../../../constants/battle/events.ts'
import { TRIGGER } from '../../../../constants/cards/effects.ts'
import { effectOwner } from '../../players.ts'
import type { EffectHandler } from '../types.ts'

export const scheduleTurnStart: EffectHandler = {
  apply({ state, owner, effect, source, context }) {
    const recipient = effectOwner(owner, effect.side)
    const player = state.players[recipient]

    if (!effect.effects?.length) throw new Error(`Missing scheduled effects on ${source.cardId}`)
    player.nextTurnStartEffects ??= []
    player.nextTurnStartEffects.push({
      kind: RESOLUTION_STEP.TRIGGER, trigger: TRIGGER.TURN_START, owner: recipient,
      source: { cardId: source.cardId, instanceId: source.instanceId, concealedCost: source.concealedCost },
      context: { sourceOwner: context?.sourceOwner ?? owner }, effects: effect.effects,
    })
  },
}
