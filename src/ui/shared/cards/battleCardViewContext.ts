import { createContext } from 'react'
import type { battleCardView } from '../../../locales/battleAbility.ts'
import type { CardDefinition } from '../../../game/cards/definition.ts'
import type { PlayerIndex } from '../../../game/battle/types.ts'

export const BattleCardViewContext = createContext<((card: CardDefinition, owner: PlayerIndex) => ReturnType<typeof battleCardView>) | null>(null)
