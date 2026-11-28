import { readJsonFiles } from '../readJsonFiles.node.ts'
import type { DeckFile } from './index.ts'

export const deckFiles = readJsonFiles<DeckFile>(import.meta.dirname, '*.json')
