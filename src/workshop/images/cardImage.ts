import { WORKSHOP_IMAGE_KIND, readWorkshopImage, writeWorkshopImage } from './workshopImage.ts'
import { officialCardsById } from '../../catalog/cards/index.ts'
import type { CardDraft } from '../cardDraft.ts'
import { parseWorkshopCard } from '../parseCard.ts'

export function writeWorkshopCardImage(image: Blob, card: CardDraft) {
  const { includedInGame: _includedInGame, ...definition } = parseWorkshopCard(card)

  return writeWorkshopImage(image, WORKSHOP_IMAGE_KIND.CARD, definition)
}

export async function readWorkshopCardImage(image: Blob) {
  const card = parseWorkshopCard(await readWorkshopImage(image, WORKSHOP_IMAGE_KIND.CARD))

  if (officialCardsById.has(card.id)) throw new Error(`Workshop card image uses a built-in card ID: ${card.id}`)

  return card
}
