import { RESOLUTION_STEP } from '../../../constants/battle/events.ts'
import { TRIGGER } from '../../../constants/cards/effects.ts'
import type { EffectHandler } from './types.ts'

export const reactToCardsThisTurn: EffectHandler = {
  apply({ state, owner, effect, source, context }) {
    if (!effect.effects?.length) throw new Error(`Missing card reaction effects on ${source.cardId}`)

    const player = state.players[owner]
    const reactions = player.turnCardReactions ??= []

    reactions.push({ kind: RESOLUTION_STEP.TRIGGER, trigger: TRIGGER.FRIENDLY_CARD_PLAYED, owner,
      source: { cardId: source.cardId, instanceId: source.instanceId }, effects: effect.effects,
      context: { sourceOwner: context?.sourceOwner ?? owner } })
  },
}
