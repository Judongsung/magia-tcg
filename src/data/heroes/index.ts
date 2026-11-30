import { heroFiles } from '#hero-files'
import type { HeroDefinition } from '../../game/heroes/definition.ts'
import { orderedCatalog } from '../orderedCatalog.ts'

// Decks without a selected hero use the first eligible hero in catalog order.
export const officialHeroes = orderedCatalog<HeroDefinition>(heroFiles)

export const playableOfficialHeroes = officialHeroes.filter(hero => !hero.opponentOnly)

export const heroes = [...officialHeroes]

export function setWorkshopHeroes(workshop: HeroDefinition[]) {
  heroes.splice(officialHeroes.length, heroes.length - officialHeroes.length, ...workshop)
}

export function registerTestHero(hero: HeroDefinition) {
  if (heroes.some(existing => existing.id === hero.id)) throw new Error('Duplicate test hero')

  heroes.push(hero)

  return () => {
    const index = heroes.indexOf(hero)

    if (index >= 0) heroes.splice(index, 1)
  }
}
