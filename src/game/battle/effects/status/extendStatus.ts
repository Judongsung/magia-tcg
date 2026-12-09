import { statusStacks } from '../../values.ts'
import { STATUS } from '../../../../constants/battle/mechanics.ts'
import { targetStatus } from '../../board/status.ts'
import { resolvedIds } from '../targets.ts'
import type { EffectHandler } from '../types.ts'

export const extendStatus: EffectHandler = {
  refreshAuras: true,
  apply(context) {
    const { state, owner, effect } = context

    for (const id of resolvedIds(context)) {
      const statusKey = effect.status!
      const status = targetStatus(state, owner, id)?.store[statusKey]
      const extension = effect.duration ?? 0

      if (!status) continue
      if (statusKey === STATUS.POISON) status.stacks += statusStacks(state, owner, statusKey, extension)
      else if (status.duration !== null) status.duration += extension
    }
  },
}
