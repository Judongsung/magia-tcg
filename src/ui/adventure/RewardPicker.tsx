import { useState } from 'react'
import { cardsById } from '../../data/cards/index.ts'
import type { GameText } from '../../locales/types.ts'
import { CardChoiceButton } from '../shared/CardChoiceButton.tsx'

export function RewardPicker({ options, count, text, onConfirm }: {
  options: string[]; count: number; text: GameText; onConfirm: (ids: string[]) => void
}) {
  const [selected, setSelected] = useState<number[]>([])

  function toggle(index: number) {
    setSelected(previous => {
      if (previous.includes(index)) return previous.filter(entry => entry !== index)
      if (count === 1) return [index]

      return previous.length < count ? [...previous, index] : previous
    })
  }

  return <>
    <div className="adventure-rewards">
      {options.map((id, index) => {
        const card = cardsById.get(id)!
        const picked = selected.includes(index)
        const unavailable = count > 1 && selected.length === count && !picked

        return <CardChoiceButton key={index} card={card} text={text} selected={picked}
          unavailable={unavailable} onPick={() => toggle(index)} />
      })}
    </div>
    <button className="menu-button adventure-action" type="button" disabled={selected.length !== count}
      onClick={() => onConfirm(selected.map(index => options[index]))}>{text.adventure.confirm} · {selected.length}/{count}</button>
  </>
}
