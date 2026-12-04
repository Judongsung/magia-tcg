import { registerBattleCards } from '../../src/data/cards/index.ts'
import { registerTestHero } from '../../src/data/heroes/index.ts'
import type { CardDefinition } from '../../src/game/cards/definition.ts'
import type { HeroDefinition } from '../../src/game/heroes/definition.ts'

export interface SimulationCatalog {
  cards: CardDefinition[]
  hero?: HeroDefinition
}

export function registerSimulationCatalog(catalog?: SimulationCatalog) {
  if (!catalog) return

  const removeCards = registerBattleCards(catalog.cards)

  try {
    const removeHero = catalog.hero && registerTestHero(catalog.hero)

    return () => {
      removeHero?.()
      removeCards()
    }
  } catch (error) {
    removeCards()
    throw error
  }
}
