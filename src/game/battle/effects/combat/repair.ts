import { setUnitHealth, unitDamageTaken } from '../../board/unitHealth.ts'
import { BATTLE_EVENT } from '../../../../constants/battle/events.ts'
import { drawCards } from '../../turn/drawCards.ts'
import { historySubject, recordBattleEvent } from '../../history.ts'
import type { BattleLogSubject } from '../../types.ts'
import { unitTargets } from '../targets.ts'
import type { EffectHandler } from '../types.ts'

export const repair: EffectHandler = {
  apply(context) {
    const { state, owner, effect } = context
    let totalRepaired = 0
    const targets: BattleLogSubject[] = []

    for (const unit of unitTargets(context)) {
      const restored = Math.min(effect.amount!, unitDamageTaken(unit))

      setUnitHealth(unit, unit.health + restored)
      totalRepaired += restored
      if (restored > 0) targets.push(historySubject(state, owner, unit.instanceId)!)
    }

    state.players[owner].repairsPerformed += totalRepaired
    if (totalRepaired > 0) recordBattleEvent(state, owner, { kind: BATTLE_EVENT.REPAIR, amount: totalRepaired }, { targets })
    if (totalRepaired > 0 && effect.drawOnSuccess) {
      drawCards(state, owner, effect.drawOnSuccess, context.result)
    }
  },
}
