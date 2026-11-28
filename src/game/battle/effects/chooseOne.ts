import { TRIGGER } from '../../../constants/effects.ts'
import { hasOnlyFields } from './fields.ts'
import type { EffectHandler } from './types.ts'

export const chooseOne: EffectHandler = {
  supports(effect, supportsChild) {
    if (effect.trigger === TRIGGER.ENTER || !effect.choiceId || !effect.options?.length) return false
    if (!hasOnlyFields(effect, 'choiceId', 'options')) return false

    return effect.options.every(option =>
      Object.keys(option).every(key => ['id', 'effects', 'aiScore'].includes(key))
      && option.effects.every(supportsChild))
  },
  planChoices(effect, choices, path, expand) {
    return effect.options!.flatMap(option => {
      const selected = { ...choices, [effect.choiceId!]: option.id }

      return expand(option.effects, selected, `${path}/${option.id}`)
    })
  },
  apply({ source, effect, choices, path }) {
    const selectedId = choices[effect.choiceId!]
    const option = effect.options?.find(candidate => candidate.id === selectedId)

    if (!option) throw new Error(`Missing choice for ${source.cardId} at ${path}`)

    return { effects: option.effects, path: `${path}/${option.id}` }
  },
}
