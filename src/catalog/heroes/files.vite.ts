import type { HeroDefinition } from '../../game/heroes/definition.ts'
import type { CatalogFile } from '../catalogFile.ts'

export const heroFiles = import.meta.glob<CatalogFile<HeroDefinition>>('./*.json', { base: '../../data/heroes', eager: true, import: 'default' })
