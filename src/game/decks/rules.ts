import { CARD_TYPES, DECK_CARD_TAGS } from '../../constants/cards.ts'
import type { CardDefinition } from '../cards/definition.ts'
import { DECK_ISSUES, DECK_LIMITS } from '../../constants/decks.ts'
import type { CardCountChange, DeckCardEntry, DeckIssue } from './definition.ts'

const SYSTEM_FACTION = 'system'
const NEUTRAL_FACTION = 'neutral'

export function canBuildWith(card: CardDefinition, faction: string) {
  return card.collectible !== false && card.faction !== SYSTEM_FACTION
    && (card.faction === NEUTRAL_FACTION || card.faction === faction)
}

export function deckSize(entries: DeckCardEntry[]) {
  return entries.reduce((total, row) => total + row.count, 0)
}

// The editor also validates partially built decks. Finishing requires exactly the target size.
export function deckIssue(entries: DeckCardEntry[], faction: string, cards: ReadonlyMap<string, CardDefinition>, mode: 'standard' | 'adventure' = 'standard'): DeckIssue | null {
  const seen = new Set<string>()
  let leads = 0
  let projects = 0
  for (const row of entries) {
    if (!row || !Number.isInteger(row.count) || row.count < 1 || seen.has(row.cardId)) return DECK_ISSUES.INVALID
    seen.add(row.cardId)
    const card = cards.get(row.cardId)
    // Adventure rewards can add collectible cards from another faction.
    if (!card || !canBuildWith(card, mode === 'adventure' ? card.faction : faction)) return DECK_ISSUES.INELIGIBLE
    if (card.tags.includes(DECK_CARD_TAGS.UNIQUE) && row.count > DECK_LIMITS.unique) return DECK_ISSUES.UNIQUE
    if (mode === 'standard' && row.count > DECK_LIMITS.copies) return DECK_ISSUES.COPIES
    if (card.tags.includes(DECK_CARD_TAGS.LEAD)) leads += row.count
    if (card.type === CARD_TYPES.PROJECT) projects += row.count
  }
  if (projects > DECK_LIMITS.project) return DECK_ISSUES.PROJECT
  if (leads > DECK_LIMITS.lead) return DECK_ISSUES.LEAD
  if (mode === 'standard' && deckSize(entries) > DECK_LIMITS.size) return DECK_ISSUES.SIZE
  return null
}

export function isCompleteDeck(entries: DeckCardEntry[], faction: string, cards: ReadonlyMap<string, CardDefinition>) {
  return deckIssue(entries, faction, cards) === null && deckSize(entries) === DECK_LIMITS.size
}

export function changeCardCount(entries: DeckCardEntry[], cardId: string, delta: CardCountChange): DeckCardEntry[] {
  if (!entries.some(row => row.cardId === cardId)) {
    return delta === 1 ? [...entries, { cardId, count: 1 }] : entries
  }
  return entries.map(row => row.cardId === cardId ? { ...row, count: row.count + delta } : row)
    .filter(row => row.count > 0)
}
