import type { DeckDefinition } from '../../../game/decks/definition.ts'

export const startingDeckFiles = import.meta.glob<Pick<DeckDefinition, 'heroId' | 'cards'>>('./*.json', {
  base: '../../../data/adventure/starting-decks',
  eager: true,
  import: 'default',
})
