import type { EffectContext, EffectHandler } from '../types.ts'

export const chooseOne = {
  apply({ source, effect, choices, path }: Pick<EffectContext, 'source' | 'effect' | 'choices' | 'path'>) {
    const selectedId = choices[effect.choiceId!]
    const option = effect.options?.find(candidate => candidate.id === selectedId)

    if (!option) throw new Error(`Missing choice for ${source.cardId} at ${path}`)

    return { effects: option.effects, path: `${path}/${option.id}` }
  },
} satisfies EffectHandler
