import { moveCard as move } from '../../board/zones.ts'
import { resolvedIds } from '../targets.ts'
import type { EffectHandler } from '../types.ts'

export const moveCard: EffectHandler = {
  apply(context) {
    const { state, owner, effect } = context

    for (const id of resolvedIds(context)) move(state, owner, id, effect, context.result)
  },
}
