import { join } from 'node:path'
import type { DeckDefinition } from '../../../game/decks/definition.ts'
import { readJsonFiles } from '../../readJsonFiles.node.ts'

export const startingDeckFiles = readJsonFiles<Pick<DeckDefinition, 'heroId' | 'cards'>>(join(import.meta.dirname, '../../../data/adventure/starting-decks'), '*.json')
