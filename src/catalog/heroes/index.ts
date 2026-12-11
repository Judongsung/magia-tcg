import { heroFiles } from '#hero-files'
import type { HeroDefinition } from '../../game/heroes/definition.ts'
import { orderedCatalog } from '../orderedCatalog.ts'

// Decks without a selected hero use the first eligible hero in catalog order.
export const officialHeroes = orderedCatalog<HeroDefinition>(heroFiles)

export const playableOfficialHeroes = officialHeroes.filter(hero => !hero.opponentOnly)

export const officialHeroesById: ReadonlyMap<string, HeroDefinition> = new Map(officialHeroes.map(hero => [hero.id, hero]))
