import { targetStatus } from '../../board/status.ts'
import { resolvedIds } from '../targets.ts'
import type { EffectHandler } from '../types.ts'

export const removeStatus: EffectHandler = {
  refreshAuras: true,
  apply(context) {
    const { state, owner, effect } = context

    for (const id of resolvedIds(context)) {
      const store = targetStatus(state, owner, id)?.store

      if (!store) continue

      delete store[effect.status!]
    }
  },
}
