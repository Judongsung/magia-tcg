import { addPngExifComment, readPngExifComment } from '../../images/pngExif.ts'
import { cardsById } from '../cards/index.ts'
import type { CardDraft } from './cardDraft.ts'
import { parseWorkshopCard } from './savedCards.ts'

const CARD_IMAGE_FORMAT = 'magia-tcg.workshop.card'
const CARD_IMAGE_VERSION = 1

export function writeWorkshopCardImage(image: Blob, card: CardDraft) {
  return addPngExifComment(image, JSON.stringify({ format: CARD_IMAGE_FORMAT, version: CARD_IMAGE_VERSION, card: parseWorkshopCard(card) }))
}

export async function readWorkshopCardImage(image: Blob) {
  const comment = await readPngExifComment(image)

  if (!comment) throw new Error('Image has no workshop card metadata')

  const data: unknown = JSON.parse(comment)

  if (typeof data !== 'object' || data === null || !('format' in data) || data.format !== CARD_IMAGE_FORMAT
    || !('version' in data) || data.version !== CARD_IMAGE_VERSION || !('card' in data)) {
    throw new Error('Unsupported workshop card image format')
  }

  const card = parseWorkshopCard(data.card)

  if (cardsById.has(card.id)) throw new Error(`Workshop card image uses a built-in card ID: ${card.id}`)

  return card
}
