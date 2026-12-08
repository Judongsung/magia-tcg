import { RESOLUTION_STEP } from '../../../constants/battle/events.ts'
import { battleCards } from '../cardCatalog.ts'
import { inFormation } from '../board/positions.ts'
import { conditionsMet } from './conditions.ts'
import type { BattleCard, BattleState, EffectTrigger, PlayerIndex, TriggerContext } from '../types.ts'

export function queueTrigger(state: BattleState, owner: PlayerIndex, source: BattleCard, trigger: EffectTrigger, context?: TriggerContext) {
  const card = battleCards(state).get(source.cardId)

  const rules = card?.effects.filter(effect => effect.trigger === trigger)
  if (!rules?.length) return
  const unit = state.players[owner].board.find(entry => entry?.instanceId === source.instanceId)
  const effects = rules.filter(effect => !effect.sourceInFormation || unit && inFormation(state, owner, unit))

  if (effects.some(effect => conditionsMet(state, owner, effect.conditions))) {
    state.events.push({ kind: RESOLUTION_STEP.TRIGGER, owner, source, trigger, context, ...(effects.length !== rules.length && { effects }) })
  }
}
