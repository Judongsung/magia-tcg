import type { CardDefinition } from '../../../game/cards/definition.ts'
import type { PlayerIndex } from '../../../game/battle/types.ts'

export interface CardHoverTarget {
  card: CardDefinition
  anchor: HTMLElement
  activeTags?: string[]
  owner?: PlayerIndex
}
