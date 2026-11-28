import { deckFiles } from '#deck-files'
import type { DeckDefinition } from '../../game/decks/definition.ts'
import { orderedCatalog } from '../orderedCatalog.ts'

export type DeckFile = DeckDefinition & { catalogOrder?: number }
export const decks = orderedCatalog<DeckDefinition>(deckFiles)
