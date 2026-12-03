import { HEART, MECHANICS } from '../../../constants/battle/mechanics.ts'
import { applyStatBuff } from '../board/auras.ts'
import type { EffectHandler } from './types.ts'

export const buffAllByEngineerHeartCount: EffectHandler = {
  refreshAuras: true,
  apply(context) {
    for (const unit of context.state.players[context.owner].board) {
      if (unit?.tags.includes(HEART.TAG)) applyStatBuff(context.state, context.owner, unit, MECHANICS.HEART_BUFF, MECHANICS.HEART_BUFF)
    }
  },
}
