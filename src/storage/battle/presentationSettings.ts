import { OPPONENT_PLAY_SPEED, type OpponentPlaySpeed } from '../../constants/battle/presentation.ts'
import { GAME_STORAGE_PREFIX } from '../../constants/storage.ts'

const OPPONENT_PLAY_SPEED_KEY = `${GAME_STORAGE_PREFIX}settings.opponentPlaySpeed`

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
