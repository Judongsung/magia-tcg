import { EFFECT_TARGET, EFFECT_SIDE } from '../../../../constants/cards/effects.ts'
import { resolvedIds } from '../targets.ts'
import type { EffectHandler } from '../types.ts'

const BRANCH_TARGET_KIND = {
  UNIT: 'unit',
  HERO: 'hero',
} as const

export const branchByTargetKind: EffectHandler = {
  apply(context) {
    const id = resolvedIds(context)[0]

    if (id === undefined) return

    const kind = typeof id === 'number' ? BRANCH_TARGET_KIND.UNIT : BRANCH_TARGET_KIND.HERO
    const side = id === EFFECT_TARGET.FRIENDLY_HERO ? EFFECT_SIDE.FRIENDLY : EFFECT_SIDE.ENEMY
    const branch = context.effect.branches?.find(branch => branch.kind === kind && branch.side === side)

    if (branch) return { effects: branch.effects, path: context.path + '/' + kind, context: { ...context.context, branchTarget: id }, selectTargets: true }
  },
}
