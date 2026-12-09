import { useCallback, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { HoverPopup } from '../../shared/overlays/HoverPopup.tsx'
import { useItemReorder } from '../../shared/useItemReorder.ts'
import type { GameText } from '../../../locales/types.ts'
import './deck-picker.css'

interface DeckPickerProps {
  options: { id: string; name: string; art: ReactNode; preview?: ReactNode; select: () => void }[]
  currentId?: string
  text: GameText
  scrollKey?: string
  onAdd?: () => void
  onReorder?: (from: string, to: string) => void
  checklist?: { checkedIds: ReadonlySet<string>; toggle: (id: string) => void }
}

export function DeckPicker({ options, currentId, text, scrollKey, onAdd, onReorder, checklist }: DeckPickerProps) {
  const grid = useRef<HTMLDivElement>(null)
  const [hover, setHover] = useState<{ anchor: HTMLElement; content: ReactNode } | null>(null)
  const dismiss = useCallback(() => setHover(null), [])
  const reorder = useItemReorder(onReorder)

  useLayoutEffect(() => {
    const list = grid.current

    if (!list) return

    dismiss()
    list.scrollTop = 0
    list.querySelector('.deck-picker__tile[aria-pressed="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [dismiss, scrollKey])

  return (
    <div className="deck-picker">
      <div className="deck-picker__grid" ref={grid} {...reorder.bindings}>
        {options.map(item => {
          const tile = <button className="deck-picker__tile" type="button" key={item.id}
            data-reorder-id={onReorder ? item.id : undefined} data-drop-target={item.id === reorder.targetId || undefined}
            onDragStart={event => event.preventDefault()}
            onPointerEnter={event => {
              if (item.preview && event.pointerType !== 'touch') setHover({ anchor: event.currentTarget, content: item.preview })
            }} onPointerLeave={dismiss}
            onFocus={event => { if (item.preview) setHover({ anchor: event.currentTarget, content: item.preview }) }} onBlur={dismiss}
            aria-pressed={currentId ? item.id === currentId : undefined} onClick={item.select}>
            {item.art}
            <span className="deck-picker__name">{item.name}</span>
          </button>

          return checklist ? <div className="deck-picker__entry" key={item.id}>
            {tile}
            <input className="deck-picker__check" type="checkbox" aria-label={item.name} checked={checklist.checkedIds.has(item.id)}
              onChange={() => checklist.toggle(item.id)} />
          </div> : tile
        })}
        {onAdd && (
          <button className="deck-picker__tile deck-picker__add" type="button" onClick={onAdd}>
            <span className="deck-picker__plus" aria-hidden="true" />
            <span className="deck-picker__name">{text.freeBattle.addDeck}</span>
          </button>
        )}
      </div>
      {hover && <HoverPopup anchor={hover.anchor} className="deck-picker__tooltip" onDismiss={dismiss}>{hover.content}</HoverPopup>}
    </div>
  )
}
