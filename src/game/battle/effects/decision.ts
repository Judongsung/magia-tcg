import { RESOLUTION_STEP } from '../../../constants/battle/events.ts'
import { TRIGGER } from '../../../constants/cards/effects.ts'
import { automaticSelection, usesAutomaticChoices } from '../resolution/autoChoice.ts'
import type { EffectContext } from './types.ts'
import { choiceOptions } from '../resolution/choicePlan.ts'

export function effectDecision(context: EffectContext, key: string, candidates: (string | number)[], resumeContext = context.context) {
  const { state, owner, source, choices, path, targetIds, secondaryIds } = context

  if (!candidates.length) return undefined
  if (choices[key] !== undefined) return choices[key]

  const options = choiceOptions(key, candidates)

  if (usesAutomaticChoices(state, owner)) return automaticSelection(state, options)[key]

  state.pendingChoice = { owner, options, step: { kind: RESOLUTION_STEP.EFFECT, owner, source, effect: context.effect,
    trigger: TRIGGER.PLAY, path, choices, targetIds, secondaryIds, context: resumeContext } }

  return undefined
}
