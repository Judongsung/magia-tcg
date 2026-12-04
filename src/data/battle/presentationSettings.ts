import { OPPONENT_PLAY_SPEED, type OpponentPlaySpeed } from '../../constants/battle/presentation.ts'

const OPPONENT_PLAY_SPEED_KEY = 'magia-tcg.settings.opponentPlaySpeed'

export function loadOpponentPlaySpeed(): OpponentPlaySpeed {
  try {
    const saved = localStorage.getItem(OPPONENT_PLAY_SPEED_KEY)
    const speed = Object.values(OPPONENT_PLAY_SPEED).find(option => option === saved)

    if (speed) return speed
  } catch (error) {
    console.error('Could not load opponent play speed', error)
  }

  return OPPONENT_PLAY_SPEED.NORMAL
}

export function saveOpponentPlaySpeed(speed: OpponentPlaySpeed) {
  localStorage.setItem(OPPONENT_PLAY_SPEED_KEY, speed)
}
