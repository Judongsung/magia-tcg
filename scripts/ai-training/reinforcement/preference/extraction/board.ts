import { PLAYER_INDICES } from '../../../../../src/constants/battle/rules.ts'
import type { BattlePlayer, BattleState, PlayerIndex } from '../../../../../src/game/battle/types.ts'

// Differences always use seat 0 minus seat 1, even when the active player changes.
const MIN_SWING = { units: 2, attack: 4, health: 4 }
const MAJORITY = 2
const MAX_TURN_GAP = 2
type Margin = typeof MIN_SWING
const METRICS = Object.keys(MIN_SWING) as (keyof Margin)[]
export const BOARD = { BEHIND: 'behind', EVEN: 'even', AHEAD: 'ahead' } as const

function totals(player: BattlePlayer) {
  const result = { units: 0, attack: 0, health: 0 }
  for (const unit of player.board) {
    if (!unit || unit.health <= 0) continue
    result.units++
    result.attack += Math.max(0, unit.attack)
    result.health += unit.health
  }

  return result
}

export function boardMargin(state: BattleState): Margin {
  const [left, right] = state.players.map(totals)

  return { units: left.units - right.units, attack: left.attack - right.attack, health: left.health - right.health }
}

export type Swing = { step: number; turn: number; from: PlayerIndex; to: PlayerIndex; before: Margin; after: Margin }

export function boardLeader(margin: Margin) {
  return PLAYER_INDICES.find(side =>
    METRICS.filter(key => side === 0 ? margin[key] > 0 : margin[key] < 0).length >= MAJORITY)
}

export function boardStanding(margin: Margin, owner: PlayerIndex) {
  const leader = boardLeader(margin)

  return leader === undefined ? BOARD.EVEN : leader === owner ? BOARD.AHEAD : BOARD.BEHIND
}

// Allow a clear -> neutral -> opposite sequence, but not stale leads across
// several turns on an empty board. A neutral board does not count as a reversal.
export function trackLead() {
  let prior: { leader: PlayerIndex; turn: number; margin: Margin } | undefined

  return (step: number, turn: number, margin: Margin): Swing | undefined => {
    const leader = boardLeader(margin)
    if (leader === undefined) return
    const old = prior
    prior = { leader, turn, margin }
    if (!old || old.leader === leader || turn - old.turn > MAX_TURN_GAP) return
    const changed = METRICS.filter(key => old.margin[key] * margin[key] < 0 &&
      Math.abs(old.margin[key] - margin[key]) >= MIN_SWING[key])
    if (changed.length < MAJORITY) return

    return { step, turn, from: old.leader, to: leader, before: old.margin, after: margin }
  }
}
