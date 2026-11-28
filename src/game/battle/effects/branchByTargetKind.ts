import { EFFECT_TARGET } from '../../../constants/effects.ts'
import { resolvedIds } from './targets.ts'
import type { EffectHandler } from './types.ts'

export const branchByTargetKind: EffectHandler = {
  apply(context) {
    const id = resolvedIds(context)[0]
    if (id === undefined) return

    const kind = typeof id === 'number' ? 'unit' : 'hero'
    const side = id === EFFECT_TARGET.FRIENDLY_HERO ? 'friendly' : 'enemy'
    const branch = context.effect.branches?.find(branch => branch.kind === kind && branch.side === side)

    if (branch) return { effects: branch.effects, path: context.path + '/' + kind, context: { branchTarget: id } }
  },
}
