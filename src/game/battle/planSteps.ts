import { EFFECT, ROOT_EFFECT_PATH, TRIGGER } from '../../constants/effects.ts'
import { chooseOne } from './effects/chooseOne.ts'
import { cardsById } from '../../data/cards/index.ts'
import { emptySlots } from './board.ts'
import { conditionsMet } from './conditions.ts'
import { discoveryOffers } from './effectPlan.ts'
import { effectTargetKey, isChosenTarget, targetCandidates } from './effects/targets.ts'
import { randomIndex } from './random.ts'
import { opponent } from './setup.ts'
import { usesAutomaticChoices } from './autoChoice.ts'
import type { BattleState, EffectSelections, ResolutionStep, TriggerStep } from './types.ts'

export function planSteps(state: BattleState, event: TriggerStep, choices: EffectSelections): ResolutionStep[] {
  const { owner, source, trigger, context } = event
  const effects = event.effects ?? cardsById.get(source.cardId)!.effects
  const steps: ResolutionStep[] = []

  for (const [index, effect] of effects.entries()) {
    if (!event.effects && effect.trigger !== trigger) continue
    if (effect.type === EFFECT.SUMMON && !emptySlots(state.players[effect.side === 'enemy' ? opponent(owner) : owner]).length) continue
    if (effect.requiresTargetKey && choices[effect.requiresTargetKey] === undefined) continue
    if ((effect.target || effect.secondaryTarget || effect.type === EFFECT.CHOOSE_ONE) && !conditionsMet(state, owner, effect.conditions)) continue

    const path = (event.path ?? ROOT_EFFECT_PATH) + '/' + index
    const select = (selector?: string, key?: string) => {
      if (isChosenTarget(selector ?? '')) return key && choices[key] !== undefined ? [choices[key]] : []

      const ids = targetCandidates(state, owner, source.instanceId, selector, effect, context)

      if (selector?.startsWith('random') && ids.length) return [ids[randomIndex(state, ids.length)]]

      return ids
    }
    if (effect.type === EFFECT.DISCOVER_CARD && !usesAutomaticChoices(state, owner)) discoveryOffers(state, effect)

    const targetIds = select(effect.target, effectTargetKey(effect, path))
    const secondaryIds = select(effect.secondaryTarget, effect.secondaryTargetKey ?? path + '/secondary')

    if (effect.type === EFFECT.CHOOSE_ONE) {
      const branch = chooseOne.apply({ state, owner, source, effect, choices, path })

      if (branch) steps.push(...planSteps(state, { ...event, effects: branch.effects, path: branch.path }, choices))
      continue
    }
    steps.push({ kind: 'effect', owner, source, trigger, choices, effect, path, targetIds, secondaryIds, context })
    if (trigger !== TRIGGER.ENTER) steps.push({ kind: 'deaths' })
  }
  if (trigger === TRIGGER.ENTER) steps.push({ kind: 'deaths' })

  return steps
}
