import { useRef, useState } from 'react'
import type { GameText } from '../../../locales/types.ts'
import { WorkshopChips } from '../shared/WorkshopChips.tsx'

const DIALOGUE_PLACEHOLDER = '{dialogue}'

export function HeroDialogueFields({ dialogues, text, onChange }: {
  dialogues: readonly string[]; text: GameText; onChange: (dialogues: string[]) => void
}) {
  const labels = text.workshop
  const [input, setInput] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  const line = input.trim()
  const chips = dialogues.map((name, index) => ({
    id: index, name, removeLabel: labels.removeDialogue.replace(DIALOGUE_PLACEHOLDER, () => name),
  }))

  function addDialogue() {
    if (!line) return

    onChange([...dialogues, line])
    setInput('')
    inputRef.current?.focus()
  }

  return <fieldset className="card-workshop__wide card-workshop__tags">
    <legend>{labels.dialogues}</legend>
    <form className="hero-workshop__dialogue-entry" onSubmit={event => {
      event.preventDefault()
      addDialogue()
    }}>
      <input ref={inputRef} type="text" aria-label={labels.dialogueInput} value={input}
        onChange={event => setInput(event.currentTarget.value)} />
      <button type="submit" className="menu-button" disabled={!line}>{labels.addDialogue}</button>
    </form>
    <WorkshopChips label={labels.dialogues} chips={chips} stacked onRemove={index => onChange(dialogues.filter((_, i) => i !== index))} />
  </fieldset>
}
