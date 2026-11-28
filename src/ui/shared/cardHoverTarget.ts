import type { CardDefinition } from '../../game/cards/definition.ts'

export interface CardHoverTarget {
  card: CardDefinition
  anchor: HTMLElement
  activeTags?: string[]
}
