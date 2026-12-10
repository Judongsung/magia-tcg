import type { BattleCard } from '../../../game/battle/types.ts'

export type CardHoverHandler = (entry?: BattleCard, anchor?: HTMLElement, activeTags?: string[]) => void
