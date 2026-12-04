import { join } from 'node:path'
import type { DeckDefinition } from '../../../game/decks/definition.ts'
import { readJsonFiles } from '../../readJsonFiles.node.ts'

export const opponentPresetFiles = readJsonFiles<DeckDefinition>(import.meta.dirname, '*.json')
export const hellfirePresetFiles = readJsonFiles<DeckDefinition>(join(import.meta.dirname, 'hellfire'), '*.json')
