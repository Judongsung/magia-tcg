import { effectOwner } from '../players.ts'
import { RESOLUTION_STEP } from '../../../constants/battle/events.ts'
import { EFFECT, ROOT_EFFECT_PATH, TRIGGER } from '../../../constants/cards/effects.ts'
import { chooseOne } from '../effects/control/chooseOne.ts'
import { battleCards } from '../cards/cardCatalog.ts'
import { emptySlots } from '../board/board.ts'
import { conditionsMet } from './conditions.ts'
import type { BattleState, EffectSelections, ResolutionStep, TriggerStep } from '../types.ts'
import type { PreparedPlayEffect } from './unitPlay.ts'

export function planSteps(state: BattleState, event: TriggerStep, choices: EffectSelections, historyIndex?: number): ResolutionStep[] {
  const { owner, source, trigger } = event
  const context = event.context?.results ? event.context : { ...event.context, results: [] }
  const effects: PreparedPlayEffect[] = event.effects ?? battleCards(state).get(source.cardId)!.effects
  const steps: ResolutionStep[] = []

  for (const [index, effect] of effects.entries()) {
    if (!event.effects && effect.trigger !== trigger) continue
    if (effect.type === EFFECT.SUMMON && !emptySlots(state, state.players[effectOwner(owner, effect.side)]).length) continue
    if (effect.requiresTargetKey && choices[effect.requiresTargetKey] === undefined) continue
    if ((effect.target || effect.secondaryTarget || effect.type === EFFECT.CHOOSE_ONE) && !conditionsMet(state, owner, effect.conditions)) continue

    const resultIndex = effect.definitionIndex ?? index
    const path = (event.path ?? ROOT_EFFECT_PATH) + '/' + resultIndex

    if (effect.type === EFFECT.CHOOSE_ONE) {
      if (choices[effect.choiceId!] === undefined) continue
      const branch = chooseOne.apply({ source, effect, choices, path })

      if (branch) steps.push(...planSteps(state, { ...event, effects: branch.effects, path: branch.path, context: { ...context, results: [] } }, choices, historyIndex))
      continue
    }
    steps.push({ kind: RESOLUTION_STEP.EFFECT, owner, source, trigger, choices, effect, path, historyIndex, context, resultIndex })
    // Combat collects deaths after all reactions to the same attack.
    if (trigger !== TRIGGER.ENTER && trigger !== TRIGGER.FRIENDLY_UNIT_ATTACK) steps.push({ kind: RESOLUTION_STEP.DEATHS })
  }
  if (trigger === TRIGGER.ENTER) steps.push({ kind: RESOLUTION_STEP.DEATHS })

  return steps
}
