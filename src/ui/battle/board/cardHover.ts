import type { BattleCard, PlayerIndex } from '../../../game/battle/types.ts'

export type CardHoverHandler = (entry?: BattleCard, anchor?: HTMLElement, activeTags?: string[]) => void

export type BattleHoverHandler = (owner: PlayerIndex, entry?: BattleCard, anchor?: HTMLElement, activeTags?: string[], currentCost?: number) => void
