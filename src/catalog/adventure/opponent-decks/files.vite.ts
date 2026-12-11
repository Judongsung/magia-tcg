import type { OpponentDeckSource } from '../../../game/decks/definition.ts'

export const adventureOpponentFiles = import.meta.glob<OpponentDeckSource>('./*.json', { base: '../../../data/adventure/opponent-decks', eager: true, import: 'default' })
