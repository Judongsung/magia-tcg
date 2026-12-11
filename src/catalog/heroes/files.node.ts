import { join } from 'node:path'
import { readJsonFiles } from '../readJsonFiles.node.ts'
import type { HeroDefinition } from '../../game/heroes/definition.ts'
import type { CatalogFile } from '../catalogFile.ts'

export const heroFiles = readJsonFiles<CatalogFile<HeroDefinition>>(join(import.meta.dirname, '../../data/heroes'), '*.json')
