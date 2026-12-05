import type { DeckCardEntry } from '../../src/game/decks/definition.ts'
import { isRecord } from './localApi.node.ts'

export const DECK_REQUEST_LIMIT = 64 * 1024
export const ADVENTURE_STARTING_DECK_DIRECTORY = 'src/data/adventure/starting-decks'

export function cardEntries(value: unknown): DeckCardEntry[] | undefined {
  if (!Array.isArray(value) || !value.every(row =>
    isRecord(row) && typeof row.cardId === 'string' && typeof row.count === 'number'
    && Number.isSafeInteger(row.count) && row.count > 0)) return

  return value.map(({ cardId, count }) => ({ cardId, count }))
}
