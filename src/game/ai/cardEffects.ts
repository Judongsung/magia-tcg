import type { CardEffect } from '../cards/definition.ts'

export function hasEffect(effects: CardEffect[], matches: (effect: CardEffect) => boolean): boolean {
  return effects.some(effect => matches(effect)
    || (effect.effects && hasEffect(effect.effects, matches))
    || effect.branches?.some(branch => hasEffect(branch.effects, matches))
    || effect.options?.some(option => hasEffect(option.effects, matches)))
}
