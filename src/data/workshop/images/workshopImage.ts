import { addPngExifComment, readPngExifComment } from '../../../images/pngExif.ts'

export const WORKSHOP_IMAGE_KIND = { CARD: 'card', HERO: 'hero' } as const
type ImageKind = typeof WORKSHOP_IMAGE_KIND[keyof typeof WORKSHOP_IMAGE_KIND]
const FORMAT_PREFIX = 'magia-tcg.workshop.'
const FORMAT_VERSION = 1

export function writeWorkshopImage(image: Blob, kind: ImageKind, draft: unknown) {
  const metadata = { format: FORMAT_PREFIX + kind, version: FORMAT_VERSION, [kind]: draft }

  return addPngExifComment(image, JSON.stringify(metadata))
}

export async function readWorkshopImage(image: Blob, kind: ImageKind): Promise<unknown> {
  const comment = await readPngExifComment(image)

  if (!comment) throw new Error(`Image has no workshop ${kind} metadata`)

  const data: unknown = JSON.parse(comment)

  if (typeof data !== 'object' || data === null || !('format' in data) || data.format !== FORMAT_PREFIX + kind
    || !('version' in data) || data.version !== FORMAT_VERSION || !Object.hasOwn(data, kind)) {
    throw new Error(`Unsupported workshop ${kind} image format`)
  }

  return (data as Record<string, unknown>)[kind]
}
