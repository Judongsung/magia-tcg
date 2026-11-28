import { useCallback, useMemo, useState, type ReactNode } from 'react'
import type { CardDefinition } from '../../game/cards/definition.ts'
import type { GameText } from '../../locales/types.ts'
import { CardFrame } from '../shared/CardFrame.tsx'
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

  return (
    <div className="card-library">
      <div className="catalog-tabs" role="group" aria-label={text.catalog.faction}>
        <button type="button" aria-pressed={faction === null} onClick={() => setFaction(null)}>{text.catalog.all}</button>
        {Object.entries(text.catalog.factions).filter(([id]) => factions.has(id)).map(([id, name]) => (
          <button type="button" key={id} aria-pressed={faction === id} onClick={() => setFaction(id)}>{name}</button>
        ))}
      </div>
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
