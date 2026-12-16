import { BATTLE_ACTION, HERO_TARGET } from '../../../../constants/battle/rules.ts'
import { actionAt, actionGroupSize, type BattleActionGroup } from '../../../battle/actions.ts'
import { designatedSlot } from '../../../battle/board/positions.ts'
import { unitAtSlot } from '../../../battle/board/board.ts'
import { resolveAttackDefender } from '../../../battle/combat/attackDefender.ts'
import { opponent } from '../../../battle/players.ts'
import type { BattleAction, BattleState, PlayerIndex } from '../../../battle/types.ts'
import { distinctChoices } from '../../choiceCopies.ts'

function orderedPlacements(state: BattleState, owner: PlayerIndex, actions: BattleAction[]) {
  const first = actions[0]
  const pending = state.pendingSummon
  const side = pending?.boardOwner ?? owner
  const board = state.players[side].board
  const enemy = state.players[opponent(side)]
  const cardId = first.type === BATTLE_ACTION.SUMMON
    ? state.players[owner].hand.find(card => card.instanceId === first.instanceId)?.cardId : pending?.cardId
  const preferred = cardId && designatedSlot(state, side, cardId)

  const ranked = actions.map((action, index) => {
    if (action.type === BATTLE_ACTION.ATTACK) {
      const attacker = board.find(unit => unit?.instanceId === action.attackerId)
      const target = resolveAttackDefender(enemy.board, action.attackerId, action.target)
      const lethal = action.target === HERO_TARGET && (attacker?.attack ?? 0) >= enemy.health
      const trade = target && attacker && attacker.attack >= target.health

      return { index, preferred: lethal, contacts: Number(Boolean(trade)), shape: String(target?.instanceId ?? action.target) }
    }
    if (action.type !== BATTLE_ACTION.SUMMON && action.type !== BATTLE_ACTION.PLACE_SUMMON) {
      return { index, preferred: false, contacts: 0, shape: '' }
    }

    const left = Number(Boolean(board[action.slot - 1]))
    const right = Number(Boolean(board[action.slot + 1]))
    const facing = Number(Boolean(unitAtSlot(enemy.board, action.slot)))

    return { index, preferred: action.slot === preferred, contacts: left + right + facing, shape: `${left}${right}${facing}` }
  }).sort((a, b) => Number(b.preferred) - Number(a.preferred) || b.contacts - a.contacts)
  const seen = new Set<string>()
  const representatives: number[] = []
  const remaining: number[] = []

  for (const slot of ranked) {
    if (seen.has(slot.shape)) remaining.push(slot.index)
    else {
      representatives.push(slot.index)
      seen.add(slot.shape)
    }
  }

  return [...representatives, ...remaining]
}

// Sample lazily from the engine's placement × effect choices. Unused shares go to nonempty groups.
export function sampleCandidates(state: BattleState, owner: PlayerIndex, groups: BattleActionGroup[], limit: number) {
  const available = groups.map(group => distinctChoices(state, owner, group).group)
    .filter(group => actionGroupSize(group) > 0n)
  const shares = available.map(() => 0)
  let remaining = limit

  while (remaining > 0) {
    const active = shares.flatMap((count, i) => BigInt(count) < actionGroupSize(available[i]) ? [i] : [])
    const count = Math.min(remaining, active.length)

    if (!count) break
    for (let n = 0; n < count; n++) shares[active[Math.floor((n + 0.5) * active.length / count)]]++
    remaining -= count
  }

  return available.flatMap((group, index) => {
    const count = shares[index]

    if (!count) return []

    const order = orderedPlacements(state, owner, group.actions)
    const choices = actionGroupSize(group) / BigInt(order.length)

    return Array.from({ length: count }, (_, n) => {
      const slot = n % order.length
      const rounds = Math.ceil((count - slot) / order.length)
      const round = Math.floor(n / order.length)
      // Stratify each slot's subset of choices. Offset neighbouring slots inside their buckets.
      const offset = BigInt(2 * round * order.length + 2 * slot + 1)
      const choice = choices * offset / BigInt(2 * rounds * order.length)

      return actionAt(group, choice * BigInt(order.length) + BigInt(order[slot]))!
    })
  })
}
