import type { OpponentDeckSource } from '../../../game/decks/definition.ts'
import { readJsonFiles } from '../../readJsonFiles.node.ts'

export const adventureOpponentFiles = readJsonFiles<OpponentDeckSource>(import.meta.dirname, '*.json')
