import type { OpponentDeckSource } from '../../../game/decks/definition.ts'

export const adventureOpponentFiles = import.meta.glob<OpponentDeckSource>('./*.json', { eager: true, import: 'default' })
