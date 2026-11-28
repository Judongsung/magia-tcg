import { useState, type CSSProperties, type ReactNode } from 'react'
import { DECK_PICKER_GRID, DECK_PICKER_PAGE_SIZE } from '../../constants/deckPicker.ts'
import type { GameText } from '../../locales/types.ts'
import './deck-picker.css'

const gridStyle = {
  '--deck-picker-columns': DECK_PICKER_GRID.columns,
  '--deck-picker-rows': DECK_PICKER_GRID.rows,
} as CSSProperties

interface DeckPickerProps {
  options: { id: string; name: string; art: ReactNode; select: () => void }[]
  currentId?: string
  text: GameText
  onAdd?: () => void
}

export function DeckPicker({ options, currentId, text, onAdd }: DeckPickerProps) {
  const [page, setPage] = useState(() => Math.floor(Math.max(0, options.findIndex(item => item.id === currentId)) / DECK_PICKER_PAGE_SIZE))
  const pages = Math.ceil((options.length + Number(Boolean(onAdd))) / DECK_PICKER_PAGE_SIZE)

  return (
    <div className="deck-picker">
      <div className="deck-picker__grid" style={gridStyle}>
        {options.slice(page * DECK_PICKER_PAGE_SIZE, (page + 1) * DECK_PICKER_PAGE_SIZE).map(item => (
          <button className="deck-picker__tile" type="button" key={item.id}
            aria-pressed={currentId ? item.id === currentId : undefined} onClick={item.select}>
            {item.art}
            <span className="deck-picker__name">{item.name}</span>
          </button>
        ))}
        {onAdd && page === pages - 1 && (
          <button className="deck-picker__tile deck-picker__add" type="button" onClick={onAdd}>
            <span className="deck-picker__plus" aria-hidden="true" />
            <span className="deck-picker__name">{text.freeBattle.addDeck}</span>
          </button>
        )}
      </div>
      {pages > 1 && (
        <div className="deck-picker__pages">
          <button type="button" aria-label={text.freeBattle.prevPage} disabled={page === 0}
            onClick={() => setPage(page - 1)}>‹</button>
          <span>{page + 1} / {pages}</span>
          <button type="button" aria-label={text.freeBattle.nextPage} disabled={page + 1 >= pages}
            onClick={() => setPage(page + 1)}>›</button>
        </div>
      )}
    </div>
  )
}
