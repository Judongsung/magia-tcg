import { join } from 'node:path'
import type { OpponentDeckSource } from '../../../game/decks/definition.ts'
import { readJsonFiles } from '../../readJsonFiles.node.ts'

export const adventureOpponentFiles = readJsonFiles<OpponentDeckSource>(join(import.meta.dirname, '../../../data/adventure/opponent-decks'), '*.json')
