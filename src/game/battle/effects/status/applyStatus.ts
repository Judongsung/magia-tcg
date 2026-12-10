import { statusStacks } from '../../values.ts'
import { effectOwner } from '../../players.ts'
import { BATTLE_EVENT } from '../../../../constants/battle/events.ts'
import { STAT } from '../../../../constants/battle/stats.ts'
import { STATUS } from '../../../../constants/battle/mechanics.ts'
import { addStat } from '../../resolution/conditions.ts'
import { historySubject, recordBattleEvent } from '../../history.ts'
import { addStatus, targetStatus } from '../../board/status.ts'
import { resolvedIds } from '../targets.ts'
import type { EffectHandler } from '../types.ts'

export const applyStatus: EffectHandler = {
  refreshAuras: true,
  apply(context) {
    const { state, owner, source, effect } = context

    for (const id of resolvedIds(context)) {
      const target = targetStatus(state, owner, id)

      if (!target) continue

      const prior = Object.keys(target.store).filter(key => target.store[key]?.stacks)
      if (prior.length && context.result) (context.result.priorStatuses ??= []).push(...prior)

      const alternate = effect.ifTargetHasStatus
      const rule = alternate && target.store[alternate.status] ? alternate : undefined
      const status = rule?.applyStatus ?? effect.status!

      const applier = effectOwner(owner, effect.applierSide)
      const stacks = statusStacks(state, applier, status, rule ? rule.stacks : effect.stacks)

      if (stacks === 0) continue

      const added = addStatus(target.store, status, applier, source.instanceId, stacks, rule ? rule.duration : effect.duration)

      if (status === STATUS.POISON && owner !== target.side) addStat(state.players[owner], STAT.POISON, added)
      if (added > 0 && (status === STATUS.POISON || status === STATUS.EXPLOSIVE || status === STATUS.LIFESTEAL)) {
        const victim = historySubject(state, owner, id)!

        recordBattleEvent(state, target.side, { kind: BATTLE_EVENT.POISON }, { targets: [victim] })
      }
      if (status === STATUS.TECHNOLOGY && target.hero && owner === target.side) addStat(state.players[owner], STAT.TECHNOLOGY, added)
    }
  },
}
