import type { ChoiceDisplay, ChoicePlan } from '../resolution/choicePlan.ts'
import { RESOLUTION_STEP } from '../../../constants/battle/events.ts'
import { TRIGGER } from '../../../constants/cards/effects.ts'
import { automaticSelection, usesAutomaticChoices } from '../resolution/autoChoice.ts'
import type { EffectContext } from './types.ts'
import { choiceOptions, COMPLETE_CHOICE } from '../resolution/choicePlan.ts'
import { multipleTargetPlan, selectedTargets } from '../resolution/multipleTargets.ts'

function awaitDecision(context: EffectContext, options: ChoicePlan) {
  const { state, owner, source, choices, path, targetIds, secondaryIds } = context

  if (usesAutomaticChoices(state, owner)) return automaticSelection(state, options)

  state.pendingChoice = { owner, options, step: { kind: RESOLUTION_STEP.EFFECT, owner, source, effect: context.effect,
    trigger: context.trigger ?? TRIGGER.PLAY, resultIndex: context.resultIndex, historyIndex: context.historyIndex, path, choices, targetIds, secondaryIds, context: context.context } }

  return undefined
}

export function effectDecision(context: EffectContext, key: string, candidates: (string | number)[], kind: ChoiceDisplay['kind']) {
  if (!candidates.length) return
  if (context.choices[key] !== undefined) return context.choices[key]

  return awaitDecision(context, choiceOptions(key, candidates, () => ({ kind })))?.[key]
}

// Use the current zone when an earlier effect can change the choices, e.g. drawing before discarding.
export function chooseMembers(context: EffectContext, groups: number[][], max: number, kind: ChoiceDisplay['kind']) {
  if (!groups.length || max < 1) return []
  const picked = selectedTargets(context.path, context.choices)
  if (picked.length) return picked

  const plan = multipleTargetPlan(context.path, groups, { min: 1, max }, kind, COMPLETE_CHOICE)
  const automatic = awaitDecision(context, plan)

  return automatic && selectedTargets(context.path, automatic)
}
