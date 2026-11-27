import { readJsonFiles } from '../readJsonFiles.node.ts'
import type { CardDefinition } from '../../game/cards/definition.ts'

export const cardFiles = readJsonFiles<CardDefinition>(import.meta.dirname, '*/*.json')
