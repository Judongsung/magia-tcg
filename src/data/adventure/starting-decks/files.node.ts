import type { DeckDefinition } from '../../../game/decks/definition.ts'
import { readJsonFiles } from '../../readJsonFiles.node.ts'

export const startingDeckFiles = readJsonFiles<Pick<DeckDefinition, 'heroId' | 'cards'>>(import.meta.dirname, '*.json')
