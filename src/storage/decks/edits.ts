import { FACTION } from '../../constants/factions.ts'
import { GAME_STORAGE_PREFIX } from '../../constants/storage.ts'
import type { CardDefinition } from '../../game/cards/definition.ts'
import { findHero } from '../../game/heroes/registry.ts'
import type { DeckDefinition, UserDeck } from '../../game/decks/definition.ts'
import { deckIssue } from '../../game/decks/rules.ts'
import { createUserDeck, isUserDeck } from '../../game/decks/userDeck.ts'
import { orderedUserDecks } from '../../game/decks/userDeckOrder.ts'
import { decks } from '../../catalog/decks/index.ts'

const STORAGE_PREFIX = `${GAME_STORAGE_PREFIX}free-battle.user-deck.`
const IMPORTED_DECK_PREFIX = 'legacy-'
const LEGACY_PREFIX = `${GAME_STORAGE_PREFIX}free-battle.deck.`
const ORDER_KEY = `${GAME_STORAGE_PREFIX}free-battle.user-deck-order`
const defaults = new Map(decks.map(deck => [deck.id, deck]))

function validateStoredDeck(deck: UserDeck) {
  if (!isUserDeck(deck) || !deck.id || defaults.has(deck.id) || !deck.userName.trim()
    || typeof deck.heroId !== 'string' || !deck.heroId.trim() || !Array.isArray(deck.cards)
    || deck.cards.some(row => !row || typeof row.cardId !== 'string' || !row.cardId.trim() || !Number.isSafeInteger(row.count) || row.count < 1)
    || new Set(deck.cards.map(row => row.cardId)).size !== deck.cards.length) {
    throw new Error(`Invalid user deck: ${deck.id}`)
  }
}

export function saveUserDeck(deck: UserDeck, definitions: ReadonlyMap<string, CardDefinition>) {
  validateStoredDeck(deck)

  const hero = findHero(deck.heroId)

  if (!hero || hero.opponentOnly || hero.faction !== deck.faction || deckIssue(deck.cards, deck.faction, definitions) !== null) {
    throw new Error(`Invalid user deck: ${deck.id}`)
  }

  const { heroId, userName, cards, createdAt } = deck

  localStorage.setItem(STORAGE_PREFIX + deck.id, JSON.stringify({ heroId, userName, cards, createdAt }))
}

export function deleteUserDeck(deck: UserDeck) {
  validateStoredDeck(deck)

  if (deck.id.startsWith(IMPORTED_DECK_PREFIX)) {
    const presetId = deck.id.slice(IMPORTED_DECK_PREFIX.length)

    if (defaults.has(presetId)) localStorage.removeItem(LEGACY_PREFIX + presetId)
  }
  localStorage.removeItem(STORAGE_PREFIX + deck.id)
}

export function loadDeckLibrary(legacyName: (deck: DeckDefinition) => string) {
  const userDecks = new Map<string, UserDeck>()
  let loadFailed = false
  let savedOrder: string[] = []

  try {
    for (const key of Object.keys(localStorage).sort()) {
      const legacy = key.startsWith(LEGACY_PREFIX)

      if (!legacy && !key.startsWith(STORAGE_PREFIX)) continue
      try {
        const source = legacy ? defaults.get(key.slice(LEGACY_PREFIX.length)) : undefined

        if (legacy && !source) continue

        const id = source ? IMPORTED_DECK_PREFIX + source.id : key.slice(STORAGE_PREFIX.length)
        const stored = JSON.parse(localStorage.getItem(key)!)
        const heroId = source?.heroId ?? stored.heroId
        const hero = findHero(heroId)
        const faction = hero?.faction ?? FACTION.SYSTEM
        const createdAt = !source && Number.isSafeInteger(stored.createdAt) ? stored.createdAt : null
        const deck = createUserDeck({ id: heroId, faction }, source ? legacyName(source) : stored.userName, id, createdAt)

        deck.cards = source ? stored : stored.cards
        validateStoredDeck(deck)
        // A saved user copy takes precedence over its original legacy entry.
        if (!legacy || !userDecks.has(id)) userDecks.set(id, deck)
      } catch (error) {
        console.error('Could not load deck', key, error)
        loadFailed = true
      }
    }

    const order = JSON.parse(localStorage.getItem(ORDER_KEY) ?? '[]')

    if (!Array.isArray(order) || !order.every(id => typeof id === 'string')) throw new Error('Invalid saved deck order')
    savedOrder = order
  } catch (error) {
    console.error('Could not load deck library', error)
    loadFailed = true
  }

  return { library: [...decks, ...orderedUserDecks([...userDecks.values()], savedOrder)], loadFailed }
}

export function saveUserDeckOrder(decks: UserDeck[]) {
  localStorage.setItem(ORDER_KEY, JSON.stringify(decks.map(deck => deck.id)))
}
