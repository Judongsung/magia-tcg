import type { CardDefinition } from '../../game/cards/definition.ts'

export const cardFiles = import.meta.glob<CardDefinition>('./*/*.json', {
  eager: true,
  import: 'default',
})
