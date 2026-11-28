import { cardsById } from '../cards/index.ts'
import { heroes } from '../heroes/index.ts'
import type { DeckDefinition, UserDeck } from '../../game/decks/definition.ts'
import { isCompleteDeck } from '../../game/decks/rules.ts'
import { createUserDeck, isUserDeck } from '../../game/decks/userDeck.ts'
import { decks } from './index.ts'

const STORAGE_PREFIX = 'magia-tcg.free-battle.user-deck.'
const LEGACY_PREFIX = 'magia-tcg.free-battle.deck.'
const defaults = new Map(decks.map(deck => [deck.id, deck]))

function validate(deck: UserDeck) {
  const hero = heroes.find(entry => entry.id === deck.heroId)
  if (!isUserDeck(deck) || !deck.id || defaults.has(deck.id) || !deck.userName.trim()
    || !hero || hero.faction !== deck.faction || !Array.isArray(deck.cards)
    || !isCompleteDeck(deck.cards, deck.faction, cardsById)) {
    throw new Error(`Invalid user deck: ${deck.id}`)
  }
}

export function saveUserDeck(deck: UserDeck) {
  validate(deck)
  const { heroId, userName, cards, createdAt } = deck
  localStorage.setItem(STORAGE_PREFIX + deck.id, JSON.stringify({ heroId, userName, cards, createdAt }))
}

export function loadDeckLibrary(legacyName: (deck: DeckDefinition) => string) {
  const userDecks = new Map<string, UserDeck>()
  let loadFailed = false
  try {
    for (const key of Object.keys(localStorage).sort()) {
      const legacy = key.startsWith(LEGACY_PREFIX)
      if (!legacy && !key.startsWith(STORAGE_PREFIX)) continue
      try {
        const source = legacy ? defaults.get(key.slice(LEGACY_PREFIX.length)) : undefined
        if (legacy && !source) continue
        const id = source ? `legacy-${source.id}` : key.slice(STORAGE_PREFIX.length)
        const stored = JSON.parse(localStorage.getItem(key)!)
        const hero = heroes.find(entry => entry.id === (source?.heroId ?? stored.heroId))
        if (!hero) throw new Error('Unknown saved hero')
        const createdAt = !source && Number.isSafeInteger(stored.createdAt) ? stored.createdAt : null
        const deck = createUserDeck(hero, source ? legacyName(source) : stored.userName, id, createdAt)
        deck.cards = source ? stored : stored.cards
        validate(deck)
        // A saved user copy takes precedence over its original legacy entry.
        if (!legacy || !userDecks.has(id)) userDecks.set(id, deck)
      } catch (error) {
        console.error('Could not load deck', key, error)
        loadFailed = true
      }
    }
  } catch (error) {
    console.error('Could not access deck storage', error)
    loadFailed = true
  }
  return { library: [...decks, ...userDecks.values()], loadFailed }
}
