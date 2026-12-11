import { GAME_STORAGE_PREFIX } from '../../constants/storage.ts'
import { validCardAbilities, workshopCardReferences, type CardDraft } from '../../workshop/cardDraft.ts'
import { isCardDraft, parseWorkshopCard } from '../../workshop/parseCard.ts'
import { createDraftLibrary } from './draftLibrary.ts'

const STORAGE_KEY = `${GAME_STORAGE_PREFIX}workshop.cards`
const library = createDraftLibrary(STORAGE_KEY, parseWorkshopCard)
export const loadWorkshopCards = library.list

export function saveWorkshopCard(card: CardDraft) {
  if (!isCardDraft(card)) throw new Error('Invalid workshop card')

  const references = workshopCardReferences([...library.list().entries, card])

  if (!validCardAbilities(card, references)) throw new Error('Invalid workshop card abilities')

  return library.update(card.id, previous => previous ? { ...card, includedInGame: previous.includedInGame } : card)
}

export function setWorkshopCardIncluded(cardId: string, includedInGame: boolean) {
  return library.update(cardId, card => {
    if (!card) throw new Error(`Unknown workshop card: ${cardId}`)

    return { ...card, includedInGame }
  })
}

export function addWorkshopCard(card: CardDraft) {
  const draft = parseWorkshopCard(card)
  const cards = library.update(draft.id, previous => previous ?? draft)

  return { cards, added: cards.includes(draft) }
}

export function deleteWorkshopCard(cardId: string) {
  return library.update(cardId, () => undefined)
}
