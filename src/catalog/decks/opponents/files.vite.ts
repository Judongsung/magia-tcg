import type { DeckDefinition } from '../../../game/decks/definition.ts'

export const opponentPresetFiles = import.meta.glob<DeckDefinition>('./*.json', { base: '../../../data/decks/opponents', eager: true, import: 'default' })
export const hellfirePresetFiles = import.meta.glob<DeckDefinition>('./*.json', { base: '../../../data/decks/opponents/hellfire', eager: true, import: 'default' })
