import type { DeckFile } from './index.ts'

export const deckFiles = import.meta.glob<DeckFile>('./*.json', { eager: true, import: 'default' })
