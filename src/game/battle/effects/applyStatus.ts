import { BATTLE_EVENT } from '../../../constants/battleEvents.ts'
import { STAT } from '../../../constants/battleStats.ts'
import { STATUS } from '../../../constants/battleMechanics.ts'
import { addStat } from '../conditions.ts'
import { historySubject, recordBattleEvent } from '../history.ts'
import { drawCards } from '../setup.ts'
import { addStatus, targetStatus } from '../status.ts'
import { effectOwner, resolvedIds } from './targets.ts'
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
