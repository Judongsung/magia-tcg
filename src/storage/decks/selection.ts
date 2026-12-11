import { DECK_SELECTION_KEY } from '../../constants/decks.ts'

type SelectionKey = (typeof DECK_SELECTION_KEY)[keyof typeof DECK_SELECTION_KEY]

export interface DeckSelection {
  player?: string
  opponent?: string
}

export function loadDeckSelection(key: SelectionKey = DECK_SELECTION_KEY.FREE_BATTLE): DeckSelection {
  const saved = localStorage.getItem(key)

  if (saved === null) return {}

  const selection = JSON.parse(saved) as DeckSelection | null

  if (!selection || typeof selection !== 'object' || Array.isArray(selection)
    || (selection.player !== undefined && typeof selection.player !== 'string')
    || (selection.opponent !== undefined && typeof selection.opponent !== 'string')) {
    throw new Error(`Invalid deck selection: ${key}`)
  }

  return { player: selection.player, opponent: selection.opponent }
}

export function saveDeckSelection(selection: DeckSelection, key: SelectionKey = DECK_SELECTION_KEY.FREE_BATTLE) {
  localStorage.setItem(key, JSON.stringify(selection))
}
