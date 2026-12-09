import type { ReactNode } from 'react'
import type { GameText } from '../../../../locales/types.ts'
import { AssetImage } from '../../artwork/AssetImage.tsx'
import { CardCountBadge } from './CardCountBadge.tsx'
import './card-list.css'

interface ListItem {
  id: string
  cost?: number
  artUrl?: string
  artCrop?: { y: number }
}

interface CardListProps<T extends ListItem> {
  rows: readonly { item: T; name: string; count?: number; control?: ReactNode }[]
  label: string
  text: GameText
  selectedId?: string | null
  onSelect?: (id: string) => void
  onRemove?: (id: string) => void
  onHover?: (item: T, anchor: HTMLElement) => void
  onLeave?: () => void
}

export function CardList<T extends ListItem>({ rows, label, text, selectedId, onSelect, onRemove, onHover, onLeave }: CardListProps<T>) {
  return <ul className="deck-card-list" aria-label={label}>
    {rows.map(({ item, name, count, control }) => (
      <li key={item.id} className="deck-card-list__row">
        <div className="deck-card-list__item" onPointerEnter={event => {
          if (event.pointerType !== 'touch') onHover?.(item, event.currentTarget)
        }} onPointerLeave={onLeave}>
          <AssetImage assetPath={item.artUrl}
            style={{ objectPosition: `50% ${(item.artCrop?.y ?? .5) * 100}%` }} />
          <span className="deck-card-list__mana" aria-label={item.cost === undefined ? undefined : `${text.cardFrame.cost} ${item.cost}`}>{item.cost ?? '—'}</span>
          <span className="deck-card-list__name">{name}</span>
          {count !== undefined && <CardCountBadge count={count} />}
          {onRemove && <button type="button" className="deck-card-list__action"
            aria-label={text.freeBattle.removeCard.replace('{name}', name)} onClick={() => onRemove(item.id)} />}
          {onSelect && <button type="button" className="deck-card-list__action"
            aria-label={name} aria-pressed={selectedId === item.id} onClick={() => onSelect(item.id)} />}
        </div>
        {control && <span className="deck-card-list__control">{control}</span>}
      </li>
    ))}
  </ul>
}
