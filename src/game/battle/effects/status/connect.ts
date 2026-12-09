import { BATTLE_EVENT } from '../../../../constants/battle/events.ts'
import { BATTLE_RULES } from '../../../../constants/battle/rules.ts'
import { STAT } from '../../../../constants/battle/stats.ts'
import { addStat } from '../../resolution/conditions.ts'
import { historySubject, recordBattleEvent } from '../../history.ts'
import { unitTargets } from '../targets.ts'
import type { EffectHandler } from '../types.ts'

export const connect: EffectHandler = {
  refreshAuras: true,
  apply(context) {
    for (const unit of unitTargets(context)) {
      for (const other of unitTargets(context, true)) {
        if (other === unit || unit.links?.includes(other.instanceId) || unit.health <= 0 || other.health <= 0) continue

        if ((unit.links?.length ?? 0) >= BATTLE_RULES.LINK_LIMIT || (other.links?.length ?? 0) >= BATTLE_RULES.LINK_LIMIT) continue

        unit.links ??= []
        unit.links.push(other.instanceId)
        other.links ??= []
        other.links.push(unit.instanceId)
        addStat(context.state.players[context.owner], STAT.LINKS)

        const targets = [unit, other].map(target => historySubject(context.state, context.owner, target.instanceId)!)

        recordBattleEvent(context.state, context.owner, { kind: BATTLE_EVENT.CONNECT }, { targets })
      }
    }
  },
}
