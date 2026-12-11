import { parseWorkshopHero, type HeroDraft } from '../heroDraft.ts'
import { WORKSHOP_IMAGE_KIND, readWorkshopImage, writeWorkshopImage } from './workshopImage.ts'

export function writeWorkshopHeroImage(image: Blob, hero: HeroDraft) {
  const { includedInGame: _includedInGame, ...definition } = parseWorkshopHero(hero)

  return writeWorkshopImage(image, WORKSHOP_IMAGE_KIND.HERO, definition)
}

export async function readWorkshopHeroImage(image: Blob) {
  return parseWorkshopHero(await readWorkshopImage(image, WORKSHOP_IMAGE_KIND.HERO))
}
