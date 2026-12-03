import { statusStacks } from '../values.ts'
import { opponent } from '../players.ts'
import { HERO_TARGET } from '../../../constants/battle/rules.ts'
import { EFFECT_TARGET } from '../../../constants/cards/effects.ts'
import { MECHANICS, STATUS } from '../../../constants/battle/mechanics.ts'
import { STAT } from '../../../constants/battle/stats.ts'
import { addStat } from '../resolution/conditions.ts'
import { boardUnit } from '../effects/targets.ts'
import type { BattleState, PlayerIndex, StatusStore } from '../types.ts'

export function targetStatus(state: BattleState, owner: PlayerIndex, id: number | string) {
  if (id === HERO_TARGET || id === EFFECT_TARGET.FRIENDLY_HERO) {
    const side = id === HERO_TARGET ? opponent(owner) : owner

    return { side, store: state.players[side].statuses, hero: true }
  }

  const unit = boardUnit(state, id)

  if (!unit) return

  const side = state.players[owner].board.includes(unit) ? owner : opponent(owner)

  return { side, store: unit.statuses ??= {}, hero: false }
}

export function addStatus(store: StatusStore, id: string, applier: PlayerIndex, sourceId: number, stacks = 1, duration?: number | null) {
  const previous = store[id]
  const stackable = id === STATUS.POISON || id === STATUS.TECHNOLOGY
  const limit = id === STATUS.TECHNOLOGY ? MECHANICS.TECHNOLOGY_LIMIT : Infinity
  const count = stackable ? Math.min(limit, (previous?.stacks ?? 0) + stacks) : Math.max(stacks, previous?.stacks ?? 0)
  const defaultDuration = id === STATUS.COOLING ? MECHANICS.COOLING_DURATION : null
  const turns = id === STATUS.POISON ? null : duration === undefined ? defaultDuration : duration

  store[id] = { applier, sourceId, stacks: count, duration: turns === null || previous?.duration === null ? null : Math.max(turns, previous?.duration ?? 0) }

  return count - (previous?.stacks ?? 0)
}

export function gainTechnology(state: BattleState, owner: PlayerIndex, sourceId: number) {
  const player = state.players[owner]
  const amount = statusStacks(state, owner, STATUS.TECHNOLOGY, MECHANICS.FORMATION_TECH_GAIN)

  if (!amount) return

  const gain = addStatus(player.statuses, STATUS.TECHNOLOGY, owner, sourceId, amount)

  addStat(player, STAT.TECHNOLOGY, gain)
}

export function tickStatus(store: StatusStore | undefined, key: string) {
  const status = store?.[key]

  if (store && status && status.duration !== null && --status.duration <= 0) delete store[key]
}
