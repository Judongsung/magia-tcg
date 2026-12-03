import type { DeckDefinition } from '../../../game/decks/definition.ts'

export const opponentPresetFiles = import.meta.glob<DeckDefinition>('./*.json', { eager: true, import: 'default' })
