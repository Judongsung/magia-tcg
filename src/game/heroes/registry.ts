import { officialHeroesById } from '../../catalog/heroes/index.ts'
import type { HeroDefinition } from './definition.ts'

const testById = new Map<string, HeroDefinition>()
let workshopById = new Map<string, HeroDefinition>()

export function findHero(id: string | undefined) {
  if (id === undefined) return

  return officialHeroesById.get(id) ?? workshopById.get(id) ?? testById.get(id)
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
