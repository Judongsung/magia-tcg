import { validHero, type HeroDraft } from '../heroDraft.ts'
import { WORKSHOP_IMAGE_KIND, readWorkshopImage, writeWorkshopImage } from './workshopImage.ts'

function parseHero(value: unknown): HeroDraft {
  if (!validHero(value)) throw new Error('Invalid workshop hero in image')

  return value
}

export function writeWorkshopHeroImage(image: Blob, hero: HeroDraft) {
  const { includedInGame: _includedInGame, ...definition } = parseHero(hero)

  return writeWorkshopImage(image, WORKSHOP_IMAGE_KIND.HERO, definition)
}

export async function readWorkshopHeroImage(image: Blob) {
  return parseHero(await readWorkshopImage(image, WORKSHOP_IMAGE_KIND.HERO))
}
