import type { DeckDefinition } from '../../../game/decks/definition.ts'

export const opponentPresetFiles = import.meta.glob<DeckDefinition>('./*.json', { eager: true, import: 'default' })
export const hellfirePresetFiles = import.meta.glob<DeckDefinition>('./*.json', { base: './hellfire', eager: true, import: 'default' })
