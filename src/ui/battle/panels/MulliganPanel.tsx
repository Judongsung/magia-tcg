import { BATTLE_MESSAGE_KEY } from '../../../constants/battle/messages.ts'
import { BATTLE_ACTION } from '../../../constants/battle/rules.ts'
import type { ReactNode } from 'react'
import type { BattleAction, BattleCard } from '../../../game/battle/types.ts'
import { battleMessage } from '../../../locales/battleText.ts'
import type { GameText } from '../../../locales/types.ts'
import { HandChoiceDialog } from './HandChoiceDialog.tsx'
import { useMultiSelection } from '../input/useMultiSelection.ts'

type MulliganAction = Extract<BattleAction, { type: typeof BATTLE_ACTION.MULLIGAN }>

interface MulliganPanelProps {
  hand: BattleCard[]
  actions: MulliganAction[]
  text: GameText
  headerAction?: ReactNode
  onConfirm: (action: MulliganAction) => void
}

export function MulliganPanel({ hand, actions, text, headerAction, onConfirm }: MulliganPanelProps) {
  const { selected, toggle } = useMultiSelection()
  const action = actions.find(option => option.replace.length === selected.size && option.replace.every(id => selected.has(id)))
  const labels = text.battle

  return <HandChoiceDialog hand={hand} text={text} title={labels.openingHand} headerAction={headerAction}
    prompt={labels.mulliganPrompt} selected={selected} mark={labels.replaceCard} onPick={toggle}>
    <button type="button" className="menu-button" disabled={!action} onClick={event => {
      if (!action) return

      onConfirm(action)
      event.currentTarget.closest('dialog')?.close()
    }}>
      {selected.size ? battleMessage(text, BATTLE_MESSAGE_KEY.REPLACE_OPENING, { count: selected.size }) : labels.keepOpening}
    </button>
  </HandChoiceDialog>
}
