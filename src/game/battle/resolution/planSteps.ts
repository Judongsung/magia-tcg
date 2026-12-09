import { effectOwner } from '../players.ts'
import { RESOLUTION_STEP } from '../../../constants/battle/events.ts'
import { EFFECT, EFFECT_TARGET, ROOT_EFFECT_PATH, TRIGGER, TARGET_PREFIX, CHOICE_SUFFIX, isBoardPositionTarget } from '../../../constants/cards/effects.ts'
import { chooseOne } from '../effects/control/chooseOne.ts'
import { battleCards } from '../cards/cardCatalog.ts'
import { emptySlots } from '../board/board.ts'
import { conditionsMet } from './conditions.ts'
import { effectTargetKey, isChosenTarget, targetCandidates } from '../effects/targets.ts'
import { randomIndex } from '../random.ts'
import type { BattleState, EffectSelections, ResolutionStep, TriggerStep } from '../types.ts'
import type { PreparedPlayEffect } from './unitPlay.ts'

export function planSteps(state: BattleState, event: TriggerStep, choices: EffectSelections): ResolutionStep[] {
  const { owner, source, trigger, context } = event
  const effects: PreparedPlayEffect[] = event.effects ?? battleCards(state).get(source.cardId)!.effects
  const steps: ResolutionStep[] = []

  for (const [index, effect] of effects.entries()) {
    if (!event.effects && effect.trigger !== trigger) continue
    if (effect.type === EFFECT.SUMMON && !emptySlots(state, state.players[effectOwner(owner, effect.side)]).length) continue
    if (effect.requiresTargetKey && choices[effect.requiresTargetKey] === undefined) continue
    if ((effect.target || effect.secondaryTarget || effect.type === EFFECT.CHOOSE_ONE) && !conditionsMet(state, owner, effect.conditions)) continue

    const path = (event.path ?? ROOT_EFFECT_PATH) + '/' + (effect.definitionIndex ?? index)
    const select = (selector?: string, key?: string, candidates?: (number | string)[]) => {
      // This comparison needs the source's attack after the preceding effects have resolved.
      if (selector === EFFECT_TARGET.WEAKER_ENEMY_UNITS) return undefined
      // A unit's on-play effects are planned before its board slot is occupied.
      if (isBoardPositionTarget(selector)) return undefined
      if (isChosenTarget(selector ?? '')) return key && choices[key] !== undefined ? [choices[key]] : []

      const ids = candidates ?? targetCandidates(state, owner, source.instanceId, selector, effect, context)

      if (selector?.startsWith(TARGET_PREFIX.RANDOM) && ids.length) return [ids[randomIndex(state, ids.length)]]

      return ids
    }
    const targetIds = select(effect.target, effectTargetKey(effect, path), effect.playTargets)
    const secondaryIds = select(effect.secondaryTarget, effect.secondaryTargetKey ?? path + CHOICE_SUFFIX.SECONDARY, effect.playSecondaryTargets)

    if (effect.type === EFFECT.CHOOSE_ONE) {
      const branch = chooseOne.apply({ state, owner, source, effect, choices, path })

      if (branch) steps.push(...planSteps(state, { ...event, effects: branch.effects, path: branch.path }, choices))
      continue
    }
    steps.push({ kind: RESOLUTION_STEP.EFFECT, owner, source, trigger, choices, effect, path, targetIds, secondaryIds, context })
    // Combat collects deaths after all reactions to the same attack.
    if (trigger !== TRIGGER.ENTER && trigger !== TRIGGER.FRIENDLY_UNIT_ATTACK) steps.push({ kind: RESOLUTION_STEP.DEATHS })
  }
  if (trigger === TRIGGER.ENTER) steps.push({ kind: RESOLUTION_STEP.DEATHS })

  return steps
}
