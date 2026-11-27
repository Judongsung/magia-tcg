import { heroFiles } from '#hero-files'
import type { HeroDefinition } from '../../game/heroes/definition.ts'

export type HeroFile = HeroDefinition & { catalogOrder?: number }

// Decks without a selected hero use the first eligible hero in catalog order.
const entries = Object.entries(heroFiles).sort(([pathA, a], [pathB, b]) => {
  const orderA = a.catalogOrder ?? Infinity
  const orderB = b.catalogOrder ?? Infinity
  if (orderA !== orderB) return orderA - orderB
  return pathA.localeCompare(pathB, 'en')
})

export const heroes = entries.map(([path, { catalogOrder: _order, ...hero }]) => {
  if (!hero.id || path !== `./${hero.id}.json`) {
    throw new Error(`Hero ID must match the file path: ${path}`)
  }
  return hero
})
