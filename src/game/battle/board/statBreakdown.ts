import { STAT_MODIFIER_KIND as KIND } from '../../../constants/battle/values.ts'
import type { BattleState, BattleUnit, PlayerIndex } from '../types.ts'
import { calculateBoardAuras, type StatContribution } from './calculateBoardAuras.ts'

export function getStatModifiers(state: BattleState, unit: BattleUnit, viewer: PlayerIndex): StatContribution[] {
  if (unit.concealedCost !== undefined && !state.players[viewer].board.includes(unit)) return []

  const entries: StatContribution[] = (unit.statModifiers ?? []).map(modifier => ({
    ...modifier, kind: modifier.remainingTurns === undefined ? KIND.PERMANENT : KIND.TEMPORARY,
  }))

  calculateBoardAuras({ ...state }, {
    unit,
    add(kind, source, attack, health) {
      if (attack || health || kind === KIND.COPY) entries.push({ kind, source, attack, health })
    },
  })

  for (const entry of entries) {
    const source = entry.source
    if (!source || source.owner === viewer) continue

    const player = state.players[source.owner]
    const current = player.board.find(item => item?.instanceId === source.instanceId)
    const hidden = current ? current.concealedCost !== undefined
      : source.concealed || player.hand.some(item => item.instanceId === source.instanceId)
        || player.deck.some(item => item.instanceId === source.instanceId)

    if (hidden) delete entry.source
  }

  return entries
}
