import { CENTERED_ART } from '../../../constants/artwork.ts'
import { INLINE_ART_MIME_TYPE, INLINE_ART_PREFIX } from '../../../constants/assets.ts'
import { CARD_ART_ENCODING, CARD_ART_FILE_TYPES } from '../../../constants/workshop.ts'
import type { CardDraftArtwork } from '../cardDraft.ts'

export async function readCardArtwork(file: File): Promise<CardDraftArtwork> {
  if (!CARD_ART_FILE_TYPES.some(type => type === file.type)) throw new Error('Unsupported card artwork format')

  const image = await createImageBitmap(file)

  try {
    const canvas = document.createElement('canvas')
    const scale = Math.min(1, CARD_ART_ENCODING.MAX_EDGE / Math.max(image.width, image.height))
    const context = canvas.getContext('2d')

    if (!context) throw new Error('Could not create a card artwork canvas')

    canvas.width = Math.max(1, Math.round(image.width * scale))
    canvas.height = Math.max(1, Math.round(image.height * scale))
    context.drawImage(image, 0, 0, canvas.width, canvas.height)

    const url = canvas.toDataURL(INLINE_ART_MIME_TYPE, CARD_ART_ENCODING.QUALITY)

    if (!url.startsWith(INLINE_ART_PREFIX)) throw new Error('Could not encode card artwork as WebP')

    return { url, crop: CENTERED_ART }
  } finally {
    image.close()
  }
}
