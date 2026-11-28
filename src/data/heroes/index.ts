import { heroFiles } from '#hero-files'
import type { HeroDefinition } from '../../game/heroes/definition.ts'
import { orderedCatalog } from '../orderedCatalog.ts'

// Decks without a selected hero use the first eligible hero in catalog order.
export const heroes = orderedCatalog<HeroDefinition>(heroFiles)
