import { BATTLE_FIELD } from '../../constants/battle/rules.ts'
import { CARD_TAG, CARD_TYPES } from '../../constants/cards/definition.ts'
import { officialCardsById } from '../../catalog/cards/index.ts'
import type { OpponentDeckSource } from '../decks/definition.ts'
import type { DeckClue } from './deckObservation.ts'

type Preset = Pick<OpponentDeckSource, 'id' | 'heroId' | 'faction' | 'cards'>

function sampleWeight(available: number, observed: number, size: number) {
  if (available < observed) return 0

  let weight = 1

  for (let index = 0; index < observed; index++) weight *= (available - index) / (size - index)

  return weight
}

// Reserve one hypothesis for a custom deck. A ubiquitous card gives no preference over it.
export function estimateDeck(heroId: string, faction: string, clues: readonly DeckClue[], catalog: readonly Preset[]) {
  const pool = catalog.filter(deck => deck.faction === faction)
  const known = new Map<string, number>()
  const concealed = new Map<number, number>()

  for (const clue of clues) {
    if (BATTLE_FIELD.CARD_ID in clue) known.set(clue.cardId, (known.get(clue.cardId) ?? 0) + 1)
    else concealed.set(clue.concealedCost, (concealed.get(clue.concealedCost) ?? 0) + 1)
  }

  const support = pool.map(deck => {
    const contents = new Map(deck.cards.map(row => [row.cardId, row.count]))
    const hiddenCopies = new Map<number, number>()
    const size = deck.cards.reduce((total, row) => total + row.count, 0)

    for (const { cardId, count } of deck.cards) {
      const card = officialCardsById.get(cardId)

      if (card?.type !== CARD_TYPES.UNIT || !card.tags.includes(CARD_TAG.UNIDENTIFIED)) continue

      const available = Math.max(0, count - (known.get(cardId) ?? 0))

      hiddenCopies.set(card.cost, (hiddenCopies.get(card.cost) ?? 0) + available)
    }

    return { deck, weights: [
      ...Array.from(known, ([id, count]) => sampleWeight(contents.get(id) ?? 0, count, size)),
      ...Array.from(concealed, ([cost, count]) => sampleWeight(hiddenCopies.get(cost) ?? 0, count, size)),
    ] }
  })
  const frequencies = support[0]?.weights.map((_, index) => support.reduce((sum, entry) => sum + entry.weights[index], 0) / pool.length) ?? []
  const eligible = support.filter(entry => entry.deck.heroId === heroId)
  const matches = eligible.filter(entry => entry.weights.every(weight => weight > 0)).map(({ deck, weights }) => ({
    deckId: deck.id,
    logWeight: weights.reduce((sum, weight, index) => sum + Math.log(weight / frequencies[index]), -Math.log(eligible.length)),
  }))
  const maximum = Math.max(0, ...matches.map(entry => entry.logWeight))
  const other = Math.exp(-maximum)
  const candidates = matches.map(entry => ({ deckId: entry.deckId, weight: Math.exp(entry.logWeight - maximum) }))
  const total = candidates.reduce((sum, entry) => sum + entry.weight, other)

  return {
    other: other / total,
    candidates: candidates.map(entry => ({ deckId: entry.deckId, weight: entry.weight / total })).sort((a, b) => b.weight - a.weight),
  }
}
