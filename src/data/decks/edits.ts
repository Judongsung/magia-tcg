import type { CardDefinition } from '../../game/cards/definition.ts'
import { heroes } from '../heroes/index.ts'
import type { DeckDefinition, UserDeck } from '../../game/decks/definition.ts'
import { isCompleteDeck } from '../../game/decks/rules.ts'
import { createUserDeck, isUserDeck } from '../../game/decks/userDeck.ts'
import { orderedUserDecks } from '../../game/decks/userDeckOrder.ts'
import { decks } from './index.ts'

const STORAGE_PREFIX = 'magia-tcg.free-battle.user-deck.'
const IMPORTED_DECK_PREFIX = 'legacy-'
const LEGACY_PREFIX = 'magia-tcg.free-battle.deck.'
const ORDER_KEY = 'magia-tcg.free-battle.user-deck-order'
const defaults = new Map(decks.map(deck => [deck.id, deck]))

function validate(deck: UserDeck, cards: ReadonlyMap<string, CardDefinition>) {
  const hero = heroes.find(entry => entry.id === deck.heroId)

  if (!isUserDeck(deck) || !deck.id || defaults.has(deck.id) || !deck.userName.trim()
    || !hero || hero.opponentOnly || hero.faction !== deck.faction || !Array.isArray(deck.cards)
    || !isCompleteDeck(deck.cards, deck.faction, cards)) {
    throw new Error(`Invalid user deck: ${deck.id}`)
  }
}

export function saveUserDeck(deck: UserDeck, definitions: ReadonlyMap<string, CardDefinition>) {
  validate(deck, definitions)

  const { heroId, userName, cards, createdAt } = deck

  localStorage.setItem(STORAGE_PREFIX + deck.id, JSON.stringify({ heroId, userName, cards, createdAt }))
}

export function loadDeckLibrary(legacyName: (deck: DeckDefinition) => string, definitions: ReadonlyMap<string, CardDefinition>) {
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
        const hero = heroes.find(entry => entry.id === (source?.heroId ?? stored.heroId))

        if (!hero) throw new Error('Unknown saved hero')

        const createdAt = !source && Number.isSafeInteger(stored.createdAt) ? stored.createdAt : null
        const deck = createUserDeck(hero, source ? legacyName(source) : stored.userName, id, createdAt)

        deck.cards = source ? stored : stored.cards
        validate(deck, definitions)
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
