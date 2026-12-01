import { heroFiles } from '#hero-files'
import type { HeroDefinition } from '../../game/heroes/definition.ts'
import { orderedCatalog } from '../orderedCatalog.ts'

// Decks without a selected hero use the first eligible hero in catalog order.
export const officialHeroes = orderedCatalog<HeroDefinition>(heroFiles)

export const playableOfficialHeroes = officialHeroes.filter(hero => !hero.opponentOnly)

const officialById = new Map(officialHeroes.map(hero => [hero.id, hero]))
const testById = new Map<string, HeroDefinition>()
let workshopById = new Map<string, HeroDefinition>()

export function findHero(id: string | undefined) {
  if (id === undefined) return

  return officialById.get(id) ?? workshopById.get(id) ?? testById.get(id)
}

export function workshopHeroes() {
  return [...workshopById.values()]
}

export function setWorkshopHeroes(workshop: HeroDefinition[]) {
  workshopById = new Map(workshop.map(hero => [hero.id, hero]))
}

export function registerTestHero(hero: HeroDefinition) {
  if (findHero(hero.id)) throw new Error('Duplicate test hero')

  testById.set(hero.id, hero)

  return () => {
    if (testById.get(hero.id) === hero) testById.delete(hero.id)
  }
}
