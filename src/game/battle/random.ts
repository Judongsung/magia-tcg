import type { BattleState } from './types.ts'

// xorshift32, shared by every roll in a match to preserve the original seed sequence.
export function randomIndex(state: BattleState, count: number) {
  let value = state.randomState

  value ^= value << 13
  value ^= value >>> 17
  value ^= value << 5
  state.randomState = value >>> 0

  return Math.floor(state.randomState / 0x100000000 * count)
}
