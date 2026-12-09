import { RESOLUTION_STEP } from '../../../../constants/battle/events.ts'
import { EFFECT, TRIGGER, TURN_REACTION_TRIGGERS } from '../../../../constants/cards/effects.ts'
import type { EffectHandler } from '../types.ts'

export const reactThisTurn: EffectHandler = {
  apply({ state, owner, effect, source, context }) {
    const trigger = effect.type === EFFECT.REACT_TO_CARDS_THIS_TURN ? TRIGGER.FRIENDLY_CARD_PLAYED : effect.reactionTrigger

    if (!trigger || !TURN_REACTION_TRIGGERS.includes(trigger) || !effect.effects?.length) {
      throw new Error(`Invalid turn reaction on ${source.cardId}`)
    }

    const player = state.players[owner]
    const reactions = player.turnReactions ??= []

    reactions.push({ kind: RESOLUTION_STEP.TRIGGER, trigger, owner,
      source: { cardId: source.cardId, instanceId: source.instanceId }, effects: effect.effects,
      context: { sourceOwner: context?.sourceOwner ?? owner } })
  },
}
