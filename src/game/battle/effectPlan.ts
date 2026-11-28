import { HERO_TARGET } from '../../constants/battle.ts'
import { CARD_TYPES } from '../../constants/cards.ts'
import { EFFECT_TARGET, ROOT_EFFECT_PATH, TRIGGER } from '../../constants/effects.ts'
import type { CardDefinition, CardEffect } from '../cards/definition.ts'
import { cardsById } from '../../data/cards/index.ts'
import { getEffectHandler } from './effects/registry.ts'
import { effectTargetKey, effectUnits, isChosenTarget } from './effects/targets.ts'
import type { BattleState, EffectSelections, PlayerIndex } from './types.ts'

const CARD_FIELDS = new Set([
  'id', 'faction', 'type', 'cost', 'attack', 'health', 'tags', 'effects',
  'token', 'collectible', 'artUrl', 'artCrop',
])

function supportedEffect(effect: CardEffect, nested: boolean, sources: ReadonlySet<string>): boolean {
  const handler = getEffectHandler(effect.type)

  if (!handler) return false
  if (nested && effect.trigger !== undefined) return false
  if (!nested && !Object.values<string>(TRIGGER).includes(effect.trigger ?? '')) return false
  if (effect.trigger === TRIGGER.DEATH && !handler.onDeath) return false
  if (effect.trigger === TRIGGER.ENTER && isChosenTarget(effect.target ?? '')) return false

  return handler.supports(effect, child => supportedEffect(child, true, sources), id => {
    const unit = cardsById.get(id)

    return !!unit && unit.type === CARD_TYPES.UNIT && supportsCardTree(unit, sources)
  })
}

function supportsCardTree(card: CardDefinition, ancestors: ReadonlySet<string>): boolean {
  if (ancestors.has(card.id)) return false

  const sources = new Set(ancestors).add(card.id)

  return (card.type === CARD_TYPES.UNIT || card.type === CARD_TYPES.SPELL)
    && Object.keys(card).every(key => CARD_FIELDS.has(key))
    && card.effects.every(effect => supportedEffect(effect, false, sources))
}

export function supportsCard(card: CardDefinition): boolean {
  return supportsCardTree(card, new Set())
}

export function playSelections(state: BattleState, owner: PlayerIndex, card: CardDefinition, sourceId: number) {
  function expand(effects: CardEffect[], initial: EffectSelections, prefix: string): EffectSelections[] {
    let plans = [initial]

    for (const [index, effect] of effects.entries()) {
      if (effect.trigger && effect.trigger !== TRIGGER.PLAY) continue

      const path = `${prefix}/${index}`
      const handler = getEffectHandler(effect.type)

      if (!handler) throw new Error(`Unsupported effect '${effect.type}' on ${card.id}`)
      if (handler.canPlay && !handler.canPlay(state, owner, effect)) return []

      const planChoices = handler.planChoices

      if (planChoices) {
        plans = plans.flatMap(plan => planChoices(effect, plan, path, expand))
        continue
      }
      if (!effect.target || !isChosenTarget(effect.target)) continue

      const key = effectTargetKey(effect, path)
      const candidates: (number | string)[] = effectUnits(state, owner, effect.target, sourceId).map(unit => unit.instanceId)
      const canFizzle = card.type === CARD_TYPES.UNIT && effect.trigger === TRIGGER.PLAY

      if (effect.target === EFFECT_TARGET.CHOSEN_ENEMY) candidates.push(HERO_TARGET)
      if (!candidates.length && (effect.optionalTarget || canFizzle)) continue

      plans = plans.flatMap(plan => {
        if (Object.hasOwn(plan, key)) return candidates.includes(plan[key]) ? [plan] : []

        return candidates.map(id => ({ ...plan, [key]: id }))
      })
    }

    return plans
  }

  return expand(card.effects, {}, ROOT_EFFECT_PATH)
}
