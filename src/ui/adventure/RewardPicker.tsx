import { useState } from 'react'
import { cardsById } from '../../game/cards/registry.ts'
import type { GameText } from '../../locales/types.ts'
import { CardChoiceButton } from '../shared/cards/CardChoiceButton.tsx'

export function RewardPicker({ options, maxPicks, text, onConfirm }: {
  options: string[]; maxPicks: number; text: GameText; onConfirm: (ids: string[]) => void
}) {
  const [selected, setSelected] = useState<number[]>([])

  function toggle(index: number) {
    setSelected(previous => {
      if (previous.includes(index)) return previous.filter(entry => entry !== index)
      if (maxPicks === 1) return [index]

      return previous.length < maxPicks ? [...previous, index] : previous
    })
  }

  return <>
    <div className="adventure-rewards">
      {options.map((id, index) => {
        const card = cardsById.get(id)!
        const picked = selected.includes(index)
        const unavailable = maxPicks > 1 && selected.length === maxPicks && !picked

        return <CardChoiceButton key={index} card={card} text={text} selected={picked}
          unavailable={unavailable} onPick={() => toggle(index)} />
      })}
    </div>
    <button className="menu-button adventure-action" type="button" onClick={() => onConfirm(selected.map(index => options[index]))}>
      {text.adventure.confirm} · {selected.length}/{maxPicks}
    </button>
  </>
}
