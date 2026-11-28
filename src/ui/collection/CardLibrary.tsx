import { useCallback, useMemo, useState, type ReactNode } from 'react'
import type { CardDefinition } from '../../game/cards/definition.ts'
import type { GameText } from '../../locales/types.ts'
import { CardFrame } from '../shared/CardFrame.tsx'
import { FilterTabs } from '../shared/FilterTabs.tsx'
import type { CardHoverTarget } from '../shared/cardHoverTarget.ts'
import { CardHoverPreview } from '../shared/CardHoverPreview.tsx'
import { cardOrder } from '../shared/cardOrder.ts'
import './card-catalog.css'

type CardLibraryProps = { cards: CardDefinition[]; text: GameText } & (
  | { onPick: (card: CardDefinition) => void; renderDetails?: never }
  | { renderDetails: (card: CardDefinition) => ReactNode; onPick?: never }
)

export function CardLibrary({ cards, text, onPick, renderDetails }: CardLibraryProps) {
  const [faction, setFaction] = useState<string | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [hovered, setHovered] = useState<CardHoverTarget | null>(null)
  const dismiss = useCallback(() => setHovered(null), [])
  const entries = useMemo(() => cards.filter(card => faction === null || card.faction === faction)
    .sort(cardOrder(text.cards, document.documentElement.lang)), [cards, faction, text.cards])
  const factions = useMemo(() => new Set(cards.map(card => card.faction)), [cards])
  const selected = entries.find(card => card.id === selectedId) ?? entries[0]
  const tabs = [{ id: null, name: text.catalog.all }, ...Object.entries(text.catalog.factions)
    .filter(([id]) => factions.has(id)).map(([id, name]) => ({ id, name }))]

  return (
    <div className="card-library">
      <FilterTabs label={text.catalog.faction} options={tabs} selected={faction} onSelect={setFaction} />
      <div className={renderDetails ? 'catalog-body' : 'catalog-body catalog-body--list'}>
        <div className="catalog-scroll" key={faction}>
          <div className="catalog-grid">
            {entries.map(card => (
              <div className="catalog-item" key={card.id}>
                <CardFrame card={card} text={text} variant="compact" />
                <button className="catalog-select" type="button" aria-label={text.cards[card.id].name}
                  aria-pressed={renderDetails ? card.id === selected?.id : undefined}
                  onPointerEnter={event => {
                    if (onPick && event.pointerType !== 'touch') setHovered({ card, anchor: event.currentTarget })
                  }} onPointerLeave={dismiss}
                  onClick={() => onPick ? onPick(card) : setSelectedId(card.id)} />
              </div>
            ))}
          </div>
        </div>
        {selected && renderDetails?.(selected)}
      </div>
      {hovered && <CardHoverPreview {...hovered} text={text} onDismiss={dismiss} />}
    </div>
  )
}
