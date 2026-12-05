import { FACTION } from '../../constants/factions.ts'
import { BATTLE_RULES } from '../../constants/battle/rules.ts'
import { CARD_TYPES, DECK_CARD_TAGS } from '../../constants/cards/definition.ts'
import type { CardDefinition } from '../cards/definition.ts'
import { DECK_FIELD, DECK_ISSUES, DECK_LIMITS, DECK_MODE } from '../../constants/decks.ts'
import type { BattleDeck, CardCountChange, DeckCardEntry, DeckIssue } from './definition.ts'

type DeckMode = (typeof DECK_MODE)[keyof typeof DECK_MODE]
export const MINIMUM_ADVENTURE_DECK_SIZE = 2 * Math.max(BATTLE_RULES.FIRST_HAND, BATTLE_RULES.SECOND_HAND)

export function canBuildWith(card: CardDefinition, faction: string, mode: DeckMode = DECK_MODE.STANDARD) {
  if (mode === DECK_MODE.CHALLENGE) return true

  return card.collectible !== false && card.faction !== FACTION.SYSTEM
    && (mode !== DECK_MODE.STANDARD || card.faction === FACTION.NEUTRAL || card.faction === faction)
}

export function deckSize(entries: DeckCardEntry[]) {
  return entries.reduce((total, row) => total + row.count, 0)
}

// Partially built decks may be saved. Battles require the complete deck size.
export function deckIssue(
  entries: DeckCardEntry[],
  faction: string,
  cards: ReadonlyMap<string, CardDefinition>,
  mode: DeckMode = DECK_MODE.STANDARD,
): DeckIssue | null {
  const seen = new Set<string>()
  let leads = 0
  let projects = 0

  for (const row of entries) {
    if (!row || !Number.isInteger(row.count) || row.count < 1 || seen.has(row.cardId)) return DECK_ISSUES.INVALID
    seen.add(row.cardId)

    const card = cards.get(row.cardId)

    if (!card || !canBuildWith(card, faction, mode)) return DECK_ISSUES.INELIGIBLE
    if (mode === DECK_MODE.CHALLENGE) {
      if (!Number.isSafeInteger(row.count)) return DECK_ISSUES.INVALID
      continue
    }
    if (card.tags.includes(DECK_CARD_TAGS.UNIQUE) && row.count > DECK_LIMITS[DECK_ISSUES.UNIQUE]) return DECK_ISSUES.UNIQUE
    if (mode !== DECK_MODE.ADVENTURE && row.count > DECK_LIMITS[DECK_ISSUES.COPIES]) return DECK_ISSUES.COPIES
    if (card.tags.includes(DECK_CARD_TAGS.LEAD)) leads += row.count
    if (card.type === CARD_TYPES.PROJECT) projects += row.count
  }
  if (projects > DECK_LIMITS[DECK_ISSUES.PROJECT]) return DECK_ISSUES.PROJECT
  if (leads > DECK_LIMITS[DECK_ISSUES.LEAD]) return DECK_ISSUES.LEAD
  if (mode !== DECK_MODE.ADVENTURE && deckSize(entries) > DECK_LIMITS[DECK_ISSUES.SIZE]) return DECK_ISSUES.SIZE

  return null
}

export function isCompleteDeck(entries: DeckCardEntry[], faction: string, cards: ReadonlyMap<string, CardDefinition>,
  mode: typeof DECK_MODE.STANDARD | typeof DECK_MODE.OPPONENT = DECK_MODE.STANDARD) {
  return deckIssue(entries, faction, cards, mode) === null && deckSize(entries) === DECK_LIMITS[DECK_ISSUES.SIZE]
}

export function isAdventureBattleDeck(entries: DeckCardEntry[], faction: string, cards: ReadonlyMap<string, CardDefinition>, handBonus = 0) {
  // Reserve enough cards to replace the full opening hand for either player.
  return Number.isSafeInteger(handBonus) && handBonus >= 0
    && deckIssue(entries, faction, cards, DECK_MODE.ADVENTURE) === null
    && deckSize(entries) >= MINIMUM_ADVENTURE_DECK_SIZE + 2 * handBonus
}

export function minimumChallengeDeckSize(openingHandSize: number) {
  return Math.max(1, openingHandSize * 2)
}

export function isBattleDeckReady(deck: BattleDeck, cards: ReadonlyMap<string, CardDefinition>, allowOpponentDeck = false) {
  if (DECK_FIELD.MODE in deck) return isAdventureBattleDeck(deck.cards, deck.faction, cards, deck.openingHandBonus)

  if (deck.openingHandSize !== undefined) {
    const hand = deck.openingHandSize

    // A fixed encounter deck may contain generated cards. Reserve enough cards to redraw its opening hand.
    return allowOpponentDeck && deck.systemOpponent === true && Number.isSafeInteger(hand) && hand >= 0 && hand <= BATTLE_RULES.HAND_LIMIT
      && deckSize(deck.cards) >= minimumChallengeDeckSize(hand)
      && deckIssue(deck.cards, deck.faction, cards, DECK_MODE.CHALLENGE) === null
  }

  return isCompleteDeck(deck.cards, deck.faction, cards, allowOpponentDeck && deck.systemOpponent ? DECK_MODE.OPPONENT : DECK_MODE.STANDARD)
}

export function changeCardCount(entries: DeckCardEntry[], cardId: string, delta: CardCountChange): DeckCardEntry[] {
  if (!entries.some(row => row.cardId === cardId)) {
    return delta === 1 ? [...entries, { cardId, count: 1 }] : entries
  }

  return entries.map(row => row.cardId === cardId ? { ...row, count: row.count + delta } : row)
    .filter(row => row.count > 0)
}
