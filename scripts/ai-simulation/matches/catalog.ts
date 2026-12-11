import { registerTestHero } from '../../../src/game/heroes/registry.ts'
import type { CardDefinition } from '../../../src/game/cards/definition.ts'
import type { HeroDefinition } from '../../../src/game/heroes/definition.ts'

export interface SimulationCatalog {
  cards: CardDefinition[]
  hero?: HeroDefinition
}

export function registerSimulationHero(catalog?: SimulationCatalog) {
  return catalog?.hero && registerTestHero(catalog.hero)
}
