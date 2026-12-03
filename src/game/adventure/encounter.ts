import { ENCOUNTER_DIFFICULTY, ENCOUNTER_STAGE } from '../../constants/adventure.ts'
import { DECK_MODE } from '../../constants/decks.ts'
import type { AdventureEncounter } from '../../data/adventure/encounters.ts'
import { decks } from '../../data/decks/index.ts'
import type { AdventureDeck, DeckCardEntry } from '../decks/definition.ts'
import { deckSize } from '../decks/rules.ts'

export function encounterDeck(encounter: AdventureEncounter): AdventureDeck {
  const { presetId, stage, maxHealth } = encounter
  const preset = presetId === undefined ? undefined : decks.find(deck => deck.id === presetId)
  const deck = encounter.deck ?? preset

  if (!deck) throw new Error(`Unknown adventure opponent preset: ${presetId}`)
  if (stage === ENCOUNTER_STAGE.BOSS && !preset?.hellfireOpponent) throw new Error(`Expected a hellfire boss: ${deck.id}`)
  if (!Number.isSafeInteger(maxHealth) || maxHealth <= 0) {
    throw new RangeError(`Invalid encounter health for ${deck.id}: ${maxHealth}`)
  }

  const availableSize = deckSize(deck.cards)
  const requestedSize = encounter.deckSize ?? availableSize

  if (!Number.isSafeInteger(requestedSize) || requestedSize <= 0 || requestedSize > availableSize) {
    throw new RangeError(`Cannot take ${requestedSize} cards from ${deck.id}`)
  }

  const available = new Map(deck.cards.map(row => [row.cardId, row.count]))
  const order = new Set([...(encounter.priorityCards ?? []), ...available.keys()])
  const cards: DeckCardEntry[] = []
  let remaining = requestedSize

  for (const cardId of order) {
    if (remaining === 0) break

    const copies = available.get(cardId)

    if (!copies) throw new Error(`Unknown priority card ${cardId} in ${deck.id}`)

    const count = Math.min(remaining, copies)

    cards.push({ cardId, count })
    remaining -= count
  }

  return { ...deck, mode: DECK_MODE.ADVENTURE, maxHealth, cards, difficulty: encounter.difficulty ?? ENCOUNTER_DIFFICULTY[stage] }
}
