import { useLayoutEffect, useRef, useState } from 'react'
import { cardsById } from '../../data/cards/index.ts'
import type { BattleAction, BattleCard } from '../../game/battle/types.ts'
import { battleMessage } from '../../locales/battleText.ts'
import type { GameText } from '../../locales/types.ts'
import { CardFrame } from '../shared/CardFrame.tsx'

type MulliganAction = Extract<BattleAction, { type: 'mulligan' }>

interface MulliganPanelProps {
  hand: BattleCard[]
  actions: MulliganAction[]
  text: GameText
  onConfirm: (action: MulliganAction) => void
}

export function MulliganPanel({ hand, actions, text, onConfirm }: MulliganPanelProps) {
  const ref = useRef<HTMLDialogElement>(null)
  const [selected, setSelected] = useState<number[]>([])
  const action = actions.find(option => option.replace.length === selected.length && option.replace.every(id => selected.includes(id)))
  const labels = text.battle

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
    </header>
    <div className="arena-mulligan__body">
      <p id="mulligan-prompt">{labels.mulliganPrompt}</p>
      <div className="arena-mulligan__cards">
        {hand.map(entry => {
          const replacing = selected.includes(entry.instanceId)

          return <button type="button" key={entry.instanceId} aria-label={text.cards[entry.cardId].name}
            aria-pressed={replacing} onClick={() => toggle(entry.instanceId)}>
            <CardFrame card={cardsById.get(entry.cardId)!} text={text} />
            {replacing && <span className="arena-mulligan__mark">{labels.replaceCard}</span>}
          </button>
        })}
      </div>
      <button type="button" className="menu-button" disabled={!action} onClick={() => { if (action) onConfirm(action) }}>
        {selected.length ? battleMessage(text, 'replaceOpening', { count: selected.length }) : labels.keepOpening}
      </button>
    </div>
  </dialog>
}
