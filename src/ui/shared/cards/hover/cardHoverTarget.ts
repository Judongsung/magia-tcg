import type { CardDefinition } from '../../../../game/cards/definition.ts'
import type { PlayerIndex } from '../../../../game/battle/types.ts'

export interface CardHoverTarget {
  card: CardDefinition
  anchor: HTMLElement
  stats?: Pick<CardDefinition, 'attack' | 'health'>
  currentCost?: number
  activeTags?: string[]
  owner?: PlayerIndex
}
