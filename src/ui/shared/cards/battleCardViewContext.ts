import { createContext } from 'react'
import type { battleCardView } from '../../../locales/battleAbility.ts'
import type { CardDefinition } from '../../../game/cards/definition.ts'
import type { PlayerIndex } from '../../../game/battle/types.ts'

interface BattleCardPresentation {
  viewCard: (card: CardDefinition, owner: PlayerIndex) => ReturnType<typeof battleCardView>
  hiddenHealthOwner?: PlayerIndex
}

export const BattleCardViewContext = createContext<BattleCardPresentation | null>(null)
