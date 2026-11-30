const STORAGE_KEY = 'magia-tcg.free-battle.deck-selection'

export interface FreeBattleDeckSelection {
  player?: string
  opponent?: string
}

export function loadDeckSelection(): FreeBattleDeckSelection {
  const saved = localStorage.getItem(STORAGE_KEY)

  if (saved === null) return {}

  const selection = JSON.parse(saved) as FreeBattleDeckSelection | null

  if (!selection || typeof selection !== 'object' || Array.isArray(selection)
    || (selection.player !== undefined && typeof selection.player !== 'string')
    || (selection.opponent !== undefined && typeof selection.opponent !== 'string')) {
    throw new Error('Invalid free battle deck selection')
  }

  return { player: selection.player, opponent: selection.opponent }
}

export function saveDeckSelection(selection: FreeBattleDeckSelection) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(selection))
}
