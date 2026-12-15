export const BATTLE_DRAW_MOTION_MS = 220
export const BATTLE_DISCARD_MOTION_MS = 360

export const OPPONENT_PLAY_SPEED = {
  FAST: 'fast',
  NORMAL: 'normal',
  SLOW: 'slow',
} as const

export type OpponentPlaySpeed = typeof OPPONENT_PLAY_SPEED[keyof typeof OPPONENT_PLAY_SPEED]

export const OPPONENT_PLAY_HOLD_MS: Record<OpponentPlaySpeed, number> = {
  [OPPONENT_PLAY_SPEED.FAST]: 1000,
  [OPPONENT_PLAY_SPEED.NORMAL]: 2000,
  [OPPONENT_PLAY_SPEED.SLOW]: 3000,
}
