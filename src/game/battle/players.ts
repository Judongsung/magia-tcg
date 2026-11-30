import { EFFECT_SIDE } from '../../constants/cards/effects.ts'
import type { PlayerIndex } from './types.ts'

export function opponent(owner: PlayerIndex): PlayerIndex {
  return owner === 0 ? 1 : 0
}

// Card instances are positive. Each hero power has a stable negative source ID.
export function heroPowerInstanceId(owner: PlayerIndex) {
  return -1 - owner
}

export function effectOwner(owner: PlayerIndex, side?: string) {
  return side === EFFECT_SIDE.ENEMY ? opponent(owner) : owner
}
