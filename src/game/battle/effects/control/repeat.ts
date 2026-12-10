import { BATTLE_EVENT, RESOLUTION_STEP } from '../../../../constants/battle/events.ts'
import { BATTLE_RULES } from '../../../../constants/battle/rules.ts'
import { REPEAT_MODE } from '../../../../constants/cards/effects.ts'
import { battleCards } from '../../cards/cardCatalog.ts'
import { conditionsMet, matchesCard } from '../../resolution/conditions.ts'
import type { BattleState, EffectResults, ResolutionStep } from '../../types.ts'
import type { EffectHandler } from '../types.ts'

type RepeatStep = Extract<ResolutionStep, { kind: typeof RESOLUTION_STEP.REPEAT }>

export const repeat: EffectHandler = {
  apply({ owner, source, effect, trigger, path, context, historyIndex }) {
    if (!trigger || !effect.effects?.length) throw new Error(`Missing repeat body or trigger on ${source.cardId}`)

    const body = { kind: RESOLUTION_STEP.TRIGGER, owner, source, effects: effect.effects, trigger, path, context, historyIndex } as const
    const remaining = Math.min(effect.amount ?? BATTLE_RULES.REPEAT_LIMIT, BATTLE_RULES.REPEAT_LIMIT)

    return [{ kind: RESOLUTION_STEP.REPEAT, body, effect, remaining, total: remaining }]
  },
}

function shouldContinue(state: BattleState, { effect, previous, body }: RepeatStep) {
  const condition = effect.repeatWhile

  if (!condition || !previous) return true
  if (!previous.some(Boolean)) return false
  if (condition.type === REPEAT_MODE.CONDITIONS) return conditionsMet(state, body.owner, condition.conditions)

  const draw = previous.findLast(result => result?.draws?.length)?.draws?.at(-1)
  if (draw?.kind !== BATTLE_EVENT.DRAW) return false

  const card = battleCards(state).get(draw.cardId)

  return !!card && matchesCard(card, condition.filter)
}

export function resolveRepeat(state: BattleState, step: RepeatStep, queue: ResolutionStep[]) {
  if (step.remaining <= 0 || !shouldContinue(state, step)) return

  // Nested repeats share a budget, including across target choices and placements.
  const repeatBudget = step.body.context?.repeatBudget ?? { remaining: BATTLE_RULES.REPEAT_LIMIT }
  if (repeatBudget.remaining <= 0) return

  repeatBudget.remaining--
  const results: EffectResults = []
  const repeatProgress = step.effect.repeatWhile ? undefined : {
    current: step.total - step.remaining + 1, total: step.total,
  }
  const body = { ...step.body, context: { ...step.body.context, results, repeatBudget, repeatProgress } }

  // Reactions queued by the body must finish before testing the next iteration.
  if (queue === state.events) state.actionSteps.unshift(...queue.splice(0))
  if (step.remaining > 1) state.actionSteps.unshift({ ...step, body, remaining: step.remaining - 1, previous: results })
  state.actionSteps.unshift(body)
}
