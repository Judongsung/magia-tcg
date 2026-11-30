import { createContext } from 'react'
import type { CardDefinition } from '../../../game/cards/definition.ts'
import type { PlayerIndex } from '../../../game/battle/types.ts'

export const CardProgressContext = createContext<((card: CardDefinition, owner: PlayerIndex) => string[]) | null>(null)
