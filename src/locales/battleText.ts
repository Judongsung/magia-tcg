import type { CardEffect } from '../game/cards/definition.ts'
import type { AbilityText, GameText } from './types.ts'

export function effectText(owner: AbilityText, effect: CardEffect) {
  const key = effect.textKey ?? effect.choiceId
  if (!key) return undefined
  const entry = owner.effects?.[key]
  if (!entry) throw new Error(`Missing effect translation: ${key}`)
  return entry
}

// Used for both selectable options and named random outcomes.
export function optionText(owner: AbilityText, effect: CardEffect, optionId: string) {
  const entry = effectText(owner, effect)?.options?.[optionId]
  if (!entry) throw new Error(`Missing option translation: ${effect.textKey ?? effect.choiceId}/${optionId}`)
  return entry
}

export function battleMessage(
  locale: GameText, key: string, values: Record<string, string | number> = {},
) {
  const template = locale.battle[key]
  if (typeof template !== 'string') throw new Error(`Missing battle message: ${key}`)
  return template.replace(/\{(\w+)\}/g, (_, parameter: string) => {
    if (!Object.hasOwn(values, parameter)) throw new Error(`Missing parameter ${parameter} for ${key}`)
    return String(values[parameter])
  })
}

// Ask for an effect-specific decision separately from any subsequent target selection.
export function decisionPrompt(
  locale: GameText, owner: AbilityText, effect: CardEffect, fallback: 'chooseMode' | 'discover' | 'fuel',
) {
  return effectText(owner, effect)?.text ?? battleMessage(locale, fallback)
}

export function targetPrompt(locale: GameText, effect: CardEffect, step: 'primary' | 'secondary' = 'primary') {
  if (step === 'secondary') {
    if (effect.type === 'connect') return battleMessage(locale, 'secondaryConnect')
    if (effect.type === 'exile') return battleMessage(locale, 'secondaryExile')
    return battleMessage(locale, 'secondaryTarget')
  }
  const key = effect.target && Object.hasOwn(locale.battle, effect.target) ? effect.target : 'chooseTarget'
  return battleMessage(locale, key)
}
