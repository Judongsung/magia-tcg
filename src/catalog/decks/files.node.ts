import { join } from 'node:path'
import { readJsonFiles } from '../readJsonFiles.node.ts'
import type { DeckDefinition } from '../../game/decks/definition.ts'
import type { CatalogFile } from '../catalogFile.ts'

export const deckFiles = readJsonFiles<CatalogFile<DeckDefinition>>(join(import.meta.dirname, '../../data/decks/official'), '*.json')
