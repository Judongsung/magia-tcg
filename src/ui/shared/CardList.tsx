import type { CardDefinition } from '../../game/cards/definition.ts'
import type { GameText } from '../../locales/types.ts'
import { AssetImage } from './AssetImage.tsx'
import './card-list.css'

interface CardListRow {
  card: CardDefinition
  name: string
  count?: number
}

interface CardListProps {
  rows: readonly CardListRow[]
  label: string
  text: GameText
  selectedId?: string | null
  onSelect?: (cardId: string) => void
  onRemove?: (cardId: string) => void
  onHover?: (card: CardDefinition, anchor: HTMLElement) => void
  onLeave?: () => void
}

export function CardList({ rows, label, text, selectedId, onSelect, onRemove, onHover, onLeave }: CardListProps) {
  return <ul className="deck-card-list" aria-label={label}>
    {rows.map(({ card, name, count }) => (
      <li key={card.id} onPointerEnter={event => {
        if (event.pointerType !== 'touch') onHover?.(card, event.currentTarget)
      }} onPointerLeave={onLeave}>
        <AssetImage assetPath={card.artUrl}
          style={{ objectPosition: `50% ${(card.artCrop?.y ?? .5) * 100}%` }} />
        <span className="deck-card-list__mana" aria-label={`${text.cardFrame.cost} ${card.cost}`}>{card.cost}</span>
        <span className="deck-card-list__name">{name}</span>
        {count !== undefined && <span className="deck-card-list__count">×{count}</span>}
        {onRemove && <button type="button" className="deck-card-list__action"
          aria-label={text.freeBattle.removeCard.replace('{name}', name)} onClick={() => onRemove(card.id)} />}
        {onSelect && <button type="button" className="deck-card-list__action"
          aria-label={name} aria-pressed={selectedId === card.id} onClick={() => onSelect(card.id)} />}
      </li>
    ))}
  </ul>
}
