import { RESOLUTION_STEP } from '../../../constants/battle/events.ts'
import { cardsById } from '../../../data/cards/index.ts'
import { conditionsMet } from './conditions.ts'
import type { BattleCard, BattleState, EffectTrigger, PlayerIndex, TriggerContext } from '../types.ts'

export function queueTrigger(state: BattleState, owner: PlayerIndex, source: BattleCard, trigger: EffectTrigger, context?: TriggerContext) {
  const card = cardsById.get(source.cardId)

  if (card?.effects.some(effect => effect.trigger === trigger && conditionsMet(state, owner, effect.conditions))) {
    state.events.push({ kind: RESOLUTION_STEP.TRIGGER, owner, source, trigger, context })
  }
}
