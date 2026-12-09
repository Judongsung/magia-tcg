import { STAT } from '../../../constants/battle/stats.ts'
import { STATUS } from '../../../constants/battle/mechanics.ts'
import { battleCards } from '../cards/cardCatalog.ts'
import { addStatus } from '../board/status.ts'
import { addStat, matchesUnit } from '../resolution/conditions.ts'
import { statusStacks } from '../values.ts'
import type { BattlePlayer, BattleState, BattleUnit, PlayerIndex } from '../types.ts'

export function recordProjectSummon(state: BattleState, owner: PlayerIndex, project: NonNullable<BattlePlayer['project']>, unit: BattleUnit) {
  const rule = battleCards(state).get(project.cardId)?.project?.uniqueSummons
  if (!rule || !matchesUnit(state, unit, rule.filter)) return

  project.members ??= []
  if (project.members.includes(unit.cardId)) return
  project.members.push(unit.cardId)
  if (project.techTurn === state.turn) return

  project.techTurn = state.turn
  const player = state.players[owner]
  const { status, stacks } = rule.firstPerTurnStatus
  const amount = statusStacks(state, owner, status, stacks)
  if (!amount) return

  const gain = addStatus(player.statuses, status, owner, project.instanceId, amount)
  if (status === STATUS.TECHNOLOGY) addStat(player, STAT.TECHNOLOGY, gain)
}
