import { targetStatus } from '../board/status.ts'
import { resolvedIds } from './targets.ts'
import type { EffectHandler } from './types.ts'

export const extendStatus: EffectHandler = {
  refreshAuras: true,
  apply(context) {
    const { state, owner, effect } = context

    for (const id of resolvedIds(context)) {
      const store = targetStatus(state, owner, id)?.store

      if (!store) continue

      const status = store[effect.status!]

      if (status && status.duration !== null) status.duration += effect.duration ?? 0
    }
  },
}
