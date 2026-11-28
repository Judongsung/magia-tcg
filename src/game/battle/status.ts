import { EFFECT_TARGET } from '../../constants/effects.ts'
import { MECHANICS, STATUS } from '../../constants/battleMechanics.ts'
import { STAT } from '../../constants/battleStats.ts'
import { addStat } from './conditions.ts'
import { boardUnit } from './effects/targets.ts'
import { opponent } from './setup.ts'
import type { BattleState, PlayerIndex, StatusStore } from './types.ts'

export function targetStatus(state: BattleState, owner: PlayerIndex, id: number | string) {
  if (id === 'hero' || id === EFFECT_TARGET.FRIENDLY_HERO) {
    const side = id === 'hero' ? opponent(owner) : owner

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
  const limit = id === STATUS.TECHNOLOGY ? MECHANICS.technologyLimit : Infinity
  const count = stackable ? Math.min(limit, (previous?.stacks ?? 0) + stacks) : Math.max(stacks, previous?.stacks ?? 0)
  const defaultDuration = id === STATUS.POISON ? MECHANICS.poisonDuration : id === STATUS.COOLING ? MECHANICS.coolingDuration : null
  const turns = duration === undefined ? defaultDuration : duration

  store[id] = { applier, sourceId, stacks: count, duration: turns === null || previous?.duration === null ? null : Math.max(turns, previous?.duration ?? 0) }

  return count - (previous?.stacks ?? 0)
}

export function gainTechnology(state: BattleState, owner: PlayerIndex, sourceId: number) {
  const player = state.players[owner]
  const gain = addStatus(player.statuses, STATUS.TECHNOLOGY, owner, sourceId, MECHANICS.formationTechGain)

  addStat(player, STAT.TECHNOLOGY, gain)
}

export function tickStatus(store: StatusStore | undefined, key: string) {
  const status = store?.[key]

  if (store && status && status.duration !== null && --status.duration <= 0) delete store[key]
}
