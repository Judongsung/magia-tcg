import type { DeckDefinition } from '../../game/decks/definition.ts'
import type { CatalogFile } from '../catalogFile.ts'

export const deckFiles = import.meta.glob<CatalogFile<DeckDefinition>>('./*.json', { eager: true, import: 'default' })
