import { join } from 'node:path'
import { readJsonFiles } from '../readJsonFiles.node.ts'
import type { CardDefinition } from '../../game/cards/definition.ts'

export const cardFiles = readJsonFiles<CardDefinition>(join(import.meta.dirname, '../../data/cards'), '*/*.json')
