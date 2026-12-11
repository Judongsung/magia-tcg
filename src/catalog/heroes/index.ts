import { heroFiles } from '#hero-files'
import { assertDefinitionEffects } from '../../game/cards/validateEffect.ts'
import type { HeroDefinition } from '../../game/heroes/definition.ts'
import { orderedCatalog } from '../orderedCatalog.ts'

// Decks without a selected hero use the first eligible hero in catalog order.
export const officialHeroes = orderedCatalog<HeroDefinition>(heroFiles)

for (const hero of officialHeroes) {
  assertDefinitionEffects(hero.power.effects, hero.id + '.power.effects')
  if (hero.power.passive) assertDefinitionEffects(hero.power.passive.effects, hero.id + '.power.passive.effects')
}

export const playableOfficialHeroes = officialHeroes.filter(hero => !hero.opponentOnly)

export const officialHeroesById: ReadonlyMap<string, HeroDefinition> = new Map(officialHeroes.map(hero => [hero.id, hero]))
