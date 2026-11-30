import { effectOwner } from '../players.ts'
import { BATTLE_EVENT } from '../../../constants/battle/events.ts'
import { STAT } from '../../../constants/battle/stats.ts'
import { STATUS } from '../../../constants/battle/mechanics.ts'
import { addStat } from '../resolution/conditions.ts'
import { historySubject, recordBattleEvent } from '../history.ts'
import { drawCards } from '../turn/drawCards.ts'
import { addStatus, targetStatus } from '../board/status.ts'
import { resolvedIds } from './targets.ts'
import type { EffectHandler } from './types.ts'

export const applyStatus: EffectHandler = {
  refreshAuras: true,
  apply(context) {
    const { state, owner, source, effect } = context
    let draw = 0

    for (const id of resolvedIds(context)) {
      const target = targetStatus(state, owner, id)

      if (!target) continue

      const alternate = effect.ifTargetHasStatus
      const rule = alternate && target.store[alternate.status] ? alternate : undefined
      const status = rule?.applyStatus ?? effect.status!
      const bonus = effect.drawIfTargetAlreadyHasStatus

      if (bonus && target.store[bonus.status]) draw = Math.max(draw, bonus.amount)

      const added = addStatus(target.store, status, effectOwner(owner, effect.applierSide), source.instanceId,
        rule ? rule.stacks : effect.stacks, rule ? rule.duration : effect.duration)

      if (status === STATUS.POISON && owner !== target.side) addStat(state.players[owner], STAT.POISON, added)
      if (added > 0 && (status === STATUS.POISON || status === STATUS.EXPLOSIVE || status === STATUS.LIFESTEAL)) {
        const victim = historySubject(state, owner, id)!

        recordBattleEvent(state, target.side, { kind: BATTLE_EVENT.POISON }, { targets: [victim] })
      }
      if (status === STATUS.TECHNOLOGY && target.hero && owner === target.side) addStat(state.players[owner], STAT.TECHNOLOGY, added)
    }
    if (draw) drawCards(state, owner, draw)
  },
}
