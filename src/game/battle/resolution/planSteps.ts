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
  const { owner, source, trigger, context } = event
  const effects: PreparedPlayEffect[] = event.effects ?? battleCards(state).get(source.cardId)!.effects
  const steps: ResolutionStep[] = []

  for (const [index, effect] of effects.entries()) {
    if (!event.effects && effect.trigger !== trigger) continue
    if (effect.type === EFFECT.SUMMON && !emptySlots(state, state.players[effectOwner(owner, effect.side)]).length) continue
    if (effect.requiresTargetKey && choices[effect.requiresTargetKey] === undefined) continue
    if ((effect.target || effect.secondaryTarget || effect.type === EFFECT.CHOOSE_ONE) && !conditionsMet(state, owner, effect.conditions)) continue

    const path = (event.path ?? ROOT_EFFECT_PATH) + '/' + (effect.definitionIndex ?? index)

    if (effect.type === EFFECT.CHOOSE_ONE) {
      const branch = chooseOne.apply({ state, owner, source, effect, choices, path })

      if (branch) steps.push(...planSteps(state, { ...event, effects: branch.effects, path: branch.path }, choices, historyIndex))
      continue
    }
    steps.push({ kind: RESOLUTION_STEP.EFFECT, owner, source, trigger, choices, effect, path, historyIndex, context })
    // Combat collects deaths after all reactions to the same attack.
    if (trigger !== TRIGGER.ENTER && trigger !== TRIGGER.FRIENDLY_UNIT_ATTACK) steps.push({ kind: RESOLUTION_STEP.DEATHS })
  }
  if (trigger === TRIGGER.ENTER) steps.push({ kind: RESOLUTION_STEP.DEATHS })

  return steps
}
