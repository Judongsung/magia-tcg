import { join } from 'node:path'
import type { DeckDefinition } from '../../../game/decks/definition.ts'
import { readJsonFiles } from '../../readJsonFiles.node.ts'

export const opponentPresetFiles = readJsonFiles<DeckDefinition>(join(import.meta.dirname, '../../../data/decks/opponents'), '*.json')
export const hellfirePresetFiles = readJsonFiles<DeckDefinition>(join(import.meta.dirname, '../../../data/decks/opponents/hellfire'), '*.json')
