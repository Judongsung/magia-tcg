import { HEART, MECHANICS } from '../../../constants/battleMechanics.ts'
import { buffUnit } from '../auras.ts'
import type { EffectHandler } from './types.ts'

export const buffAllByEngineerHeartCount: EffectHandler = {
  refreshAuras: true,
  apply(context) {
    for (const unit of context.state.players[context.owner].board) {
      if (unit?.tags.includes(HEART.TAG)) buffUnit(unit, MECHANICS.HEART_BUFF, MECHANICS.HEART_BUFF)
    }
  },
}
