import { BATTLE_MESSAGE_KEY } from '../../../constants/battle/messages.ts'
import { BATTLE_ACTION } from '../../../constants/battle/rules.ts'
import { useCallback, useContext, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { CardHoverPreview } from '../../shared/cards/hover/CardHoverPreview.tsx'
import type { CardHoverTarget } from '../../shared/cards/hover/cardHoverTarget.ts'
import { BattleCardViewContext } from '../../shared/cards/battleCardViewContext.ts'
import type { BattleAction, BattleCard } from '../../../game/battle/types.ts'
import { battleMessage } from '../../../locales/battleText.ts'
import type { GameText } from '../../../locales/types.ts'
import { CardFrame } from '../../shared/cards/CardFrame.tsx'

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
  const [selected, setSelected] = useState<number[]>([])
  const [hover, setHover] = useState<CardHoverTarget | null>(null)
  const dismiss = useCallback(() => setHover(null), [])
  const action = actions.find(option => option.replace.length === selected.length && option.replace.every(id => selected.includes(id)))
  const labels = text.battle
  const { cards } = useContext(BattleCardViewContext)!

  useLayoutEffect(() => {
    const dialog = ref.current!

    dialog.showModal()

    return () => dialog.close()
  }, [])

  function toggle(id: number) {
    setSelected(previous => previous.includes(id) ? previous.filter(value => value !== id) : [...previous, id])
  }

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
          const replacing = selected.includes(entry.instanceId)
          const card = cards.get(entry.cardId)!

          return <button type="button" key={entry.instanceId} aria-label={text.cards[entry.cardId].name}
            onPointerEnter={event => { if (event.pointerType !== 'touch') setHover({ card, anchor: event.currentTarget }) }}
            onPointerLeave={dismiss}
            aria-pressed={replacing} onClick={() => toggle(entry.instanceId)}>
            <CardFrame card={card} text={text} />
            {replacing && <span className="arena-mulligan__mark">{labels.replaceCard}</span>}
          </button>
        })}
      </div>
      <button type="button" className="menu-button" disabled={!action} onClick={() => {
        if (!action) return

        onConfirm(action)
        ref.current?.close()
      }}>
        {selected.length ? battleMessage(text, BATTLE_MESSAGE_KEY.REPLACE_OPENING, { count: selected.length }) : labels.keepOpening}
      </button>
    </div>
    {hover && <CardHoverPreview {...hover} text={text} onDismiss={dismiss} notesOnly />}
  </dialog>
}
