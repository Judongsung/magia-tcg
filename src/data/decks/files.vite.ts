import type { DeckDefinition } from '../../game/decks/definition.ts'
import type { CatalogFile } from '../catalogFile.ts'

export const deckFiles = import.meta.glob<CatalogFile<DeckDefinition>>('./*.json', { base: './official', eager: true, import: 'default' })
