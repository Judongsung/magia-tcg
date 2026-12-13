import { BATTLE_MESSAGE_KEY } from '../../../constants/battle/messages.ts'
import { BATTLE_ACTION } from '../../../constants/battle/rules.ts'
import { CARD_VARIANT } from '../../../constants/cards/definition.ts'
import { useContext, useLayoutEffect, useRef, type ReactNode } from 'react'
import { BattleCardViewContext } from '../../shared/cards/battleCardViewContext.ts'
import type { BattleAction, BattleCard } from '../../../game/battle/types.ts'
import { battleMessage } from '../../../locales/battleText.ts'
import type { GameText } from '../../../locales/types.ts'
import { CardChoiceButton } from '../../shared/cards/CardChoiceButton.tsx'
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
  const ref = useRef<HTMLDialogElement>(null)
  const { selected, toggle } = useMultiSelection()
  const action = actions.find(option => option.replace.length === selected.size && option.replace.every(id => selected.has(id)))
  const labels = text.battle
  const { cards } = useContext(BattleCardViewContext)!

  useLayoutEffect(() => {
    const dialog = ref.current!

    dialog.showModal()

    return () => dialog.close()
  }, [])

  return <dialog ref={ref} className="arena-dialog arena-mulligan" aria-labelledby="mulligan-title"
    aria-describedby="mulligan-prompt" onCancel={event => event.preventDefault()}>
    <header>
      <h2 id="mulligan-title">{labels.openingHand}</h2>
      {headerAction}
    </header>
    <div className="arena-mulligan__body">
      <p id="mulligan-prompt">{labels.mulliganPrompt}</p>
      <div className="arena-mulligan__cards">
        {hand.map(entry => {
          const replacing = selected.has(entry.instanceId)
          const card = cards.get(entry.cardId)!

          return <CardChoiceButton key={entry.instanceId} card={card} text={text} variant={CARD_VARIANT.DETAILED}
            selected={replacing} onPick={() => toggle(entry.instanceId)}>
            {replacing && <span className="arena-mulligan__mark">{labels.replaceCard}</span>}
          </CardChoiceButton>
        })}
      </div>
      <button type="button" className="menu-button" disabled={!action} onClick={() => {
        if (!action) return

        onConfirm(action)
        ref.current?.close()
      }}>
        {selected.size ? battleMessage(text, BATTLE_MESSAGE_KEY.REPLACE_OPENING, { count: selected.size }) : labels.keepOpening}
      </button>
    </div>
  </dialog>
}
