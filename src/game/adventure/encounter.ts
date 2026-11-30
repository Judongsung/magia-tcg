import { ENCOUNTER_STAGE } from '../../constants/adventure.ts'
import { DECK_MODE } from '../../constants/decks.ts'
import type { AdventureEncounter } from '../../data/adventure/encounters.ts'
import { decks } from '../../data/decks/index.ts'
import type { AdventureDeck, DeckCardEntry } from '../decks/definition.ts'
import { deckSize } from '../decks/rules.ts'

export function encounterDeck(encounter: AdventureEncounter): AdventureDeck {
  const preset = decks.find(deck => deck.id === encounter.presetId)

  if (!preset) throw new Error(`Unknown adventure opponent preset: ${encounter.presetId}`)
  if (encounter.stage === ENCOUNTER_STAGE.BOSS && !preset.hellfireOpponent) throw new Error(`Expected a hellfire boss: ${preset.id}`)
  if (!Number.isSafeInteger(encounter.deckSize) || encounter.deckSize <= 0 || encounter.deckSize > deckSize(preset.cards)) {
    throw new RangeError(`Cannot take ${encounter.deckSize} cards from ${preset.id}`)
  }
  if (!Number.isSafeInteger(encounter.maxHealth) || encounter.maxHealth <= 0) {
    throw new RangeError(`Invalid encounter health for ${preset.id}: ${encounter.maxHealth}`)
  }

  const available = new Map(preset.cards.map(row => [row.cardId, row.count]))
  const order = new Set([...(encounter.priorityCards ?? []), ...available.keys()])
  const cards: DeckCardEntry[] = []
  let remaining = encounter.deckSize

  for (const cardId of order) {
    if (remaining === 0) break

    const copies = available.get(cardId)

    if (!copies) throw new Error(`Unknown priority card ${cardId} in ${preset.id}`)

    const count = Math.min(remaining, copies)

    cards.push({ cardId, count })
    remaining -= count
  }

  return { ...preset, mode: DECK_MODE.ADVENTURE, maxHealth: encounter.maxHealth, cards }
}
