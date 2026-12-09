import { officialCardsById } from '../../src/data/cards/index.ts'
import { findHero } from '../../src/data/heroes/index.ts'
import { draftCardDefinition, validCardAbilities, workshopCardReferences } from '../../src/data/workshop/cardDraft.ts'
import { heroDefinition, parseWorkshopHero } from '../../src/data/workshop/heroDraft.ts'
import { parseWorkshopCard } from '../../src/data/workshop/savedCards.ts'
import type { DeckCardEntry } from '../../src/game/decks/definition.ts'
import { isBattleDeckReady } from '../../src/game/decks/rules.ts'
import { createUserDeck } from '../../src/game/decks/userDeck.ts'
import type { SimulationCatalog } from '../ai-simulation/matches/catalog.ts'
import { isRecord } from './localApi.node.ts'

function isCardEntry(value: unknown): value is DeckCardEntry {
  return isRecord(value) && typeof value.cardId === 'string'
    && typeof value.count === 'number' && Number.isSafeInteger(value.count)
}

function parseCatalog(cards: unknown, hero: unknown): SimulationCatalog | undefined {
  if (cards === undefined && hero === undefined) return
  if (cards !== undefined && !Array.isArray(cards)) throw new Error('Invalid workshop card catalog')

  const drafts = (cards ?? []).map(parseWorkshopCard)
  const references = workshopCardReferences(drafts)

  if (new Set(drafts.map(card => card.id)).size !== drafts.length || drafts.some(card =>
    officialCardsById.has(card.id) || card.includedInGame === false || card.artwork || !validCardAbilities(card, references))) {
    throw new Error('Invalid workshop card in simulation')
  }

  const customHero = hero === undefined ? undefined : parseWorkshopHero(hero)

  if (customHero && (customHero.includedInGame === false || customHero.artwork)) throw new Error('Invalid workshop hero in simulation')

  return { cards: drafts.map(draftCardDefinition), hero: customHero && heroDefinition(customHero) }
}

export function parseLocalSimulationTarget(id: string, value: unknown) {
  if (!isRecord(value) || !isRecord(value.deck)) return

  const { heroId, userName, cards } = value.deck

  if (typeof heroId !== 'string' || typeof userName !== 'string' || !userName.trim()
    || !Array.isArray(cards) || !cards.every(isCardEntry)) return

  const catalog = parseCatalog(value.workshopCards, value.workshopHero)
  const hero = findHero(heroId) ?? (catalog?.hero?.id === heroId ? catalog.hero : undefined)

  if (!hero || hero.opponentOnly || (catalog?.hero && catalog.hero !== hero)) return

  const deck = createUserDeck(hero, userName, id, null)
  const definitions = new Map(officialCardsById)

  deck.cards = cards
  for (const card of catalog?.cards ?? []) definitions.set(card.id, card)
  if (!isBattleDeckReady(deck, definitions)) return

  return { deck, catalog }
}
