import type { DeckDefinition } from '../../../game/decks/definition.ts'

export const startingDeckFiles = import.meta.glob<Pick<DeckDefinition, 'heroId' | 'cards'>>('./*.json', {
  eager: true,
  import: 'default',
})
