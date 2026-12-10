import { CHOICE_KIND } from '../../../constants/battle/input.ts'
import type { ChoiceDisplay } from '../resolution/choicePlan.ts'
import { RESOLUTION_STEP } from '../../../constants/battle/events.ts'
import { STOP_SELECTION, TRIGGER } from '../../../constants/cards/effects.ts'
import { automaticSelection, usesAutomaticChoices } from '../resolution/autoChoice.ts'
import type { EffectContext } from './types.ts'
import { choiceOptions } from '../resolution/choicePlan.ts'

export function effectDecision(context: EffectContext, key: string, candidates: (string | number)[], kind: ChoiceDisplay['kind'], resumeContext = context.context) {
  const { state, owner, source, choices, path, targetIds, secondaryIds } = context

  if (!candidates.length) return undefined
  if (choices[key] !== undefined) return choices[key]

  const options = choiceOptions(key, candidates, value => ({ kind: value === STOP_SELECTION ? CHOICE_KIND.OPTION : kind }))

  if (usesAutomaticChoices(state, owner)) return automaticSelection(state, options)[key]

  state.pendingChoice = { owner, options, step: { kind: RESOLUTION_STEP.EFFECT, owner, source, effect: context.effect,
    trigger: context.trigger ?? TRIGGER.PLAY, resultIndex: context.resultIndex, historyIndex: context.historyIndex, path, choices, targetIds, secondaryIds, context: resumeContext } }

  return undefined
}
