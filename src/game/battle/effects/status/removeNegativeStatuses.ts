import { STATUS } from '../../../../constants/battle/mechanics.ts'
import { targetStatus } from '../../board/status.ts'
import { resolvedIds } from '../targets.ts'
import type { EffectHandler } from '../types.ts'

export const removeNegativeStatuses: EffectHandler = {
  refreshAuras: true,
  apply(context) {
    const { state, owner } = context

    for (const id of resolvedIds(context)) {
      const store = targetStatus(state, owner, id)?.store

      if (!store) continue

      for (const status of Object.keys(store)) if (status !== STATUS.TECHNOLOGY) delete store[status]
    }
  },
}
