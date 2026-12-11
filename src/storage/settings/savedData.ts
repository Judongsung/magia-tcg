import { GAME_STORAGE_PREFIX } from '../../constants/storage.ts'

export function clearSavedGameData(storage: Storage) {
  const keys = Object.keys(storage).filter(key => key.startsWith(GAME_STORAGE_PREFIX))

  for (const key of keys) storage.removeItem(key)
}
