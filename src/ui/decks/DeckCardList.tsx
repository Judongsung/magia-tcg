import { useCallback, useState } from 'react'
import { cardsById } from '../../data/cards/index.ts'
import type { CardHoverTarget } from '../shared/cardHoverTarget.ts'
import type { DeckCardEntry } from '../../game/decks/definition.ts'
import type { PlayerIndex } from '../../game/battle/types.ts'
import type { GameText } from '../../locales/types.ts'
import { cardOrder } from '../shared/cardOrder.ts'
import { CardHoverPreview } from '../shared/CardHoverPreview.tsx'
import { AssetImage } from '../shared/AssetImage.tsx'
import './deck-card-list.css'

export function DeckCardList({ entries, text, onRemove, owner }: {
  entries: DeckCardEntry[]; text: GameText; onRemove?: (cardId: string) => void; owner?: PlayerIndex
}) {
  const [hovered, setHovered] = useState<CardHoverTarget | null>(null)
  const dismiss = useCallback(() => setHovered(null), [])
  const compare = cardOrder(text.cards, document.documentElement.lang)
  const rows = entries.map(({ cardId, count }) => {
    const card = cardsById.get(cardId)

    if (!card) throw new Error(`Unknown deck card: ${cardId}`)

    return { card, count }
  }).sort((a, b) => compare(a.card, b.card))

  return (
    <>
      <ul className="deck-card-list" aria-label={text.freeBattle.viewCards}>
        {rows.map(({ card, count }) => (
          <li key={card.id} onPointerEnter={event => {
            if (event.pointerType !== 'touch') setHovered({ card, anchor: event.currentTarget })
          }} onPointerLeave={dismiss}>
            <AssetImage assetPath={card.artUrl}
              style={{ objectPosition: `50% ${(card.artCrop?.y ?? .5) * 100}%` }} />
            <span className="deck-card-list__mana" aria-label={`${text.cardFrame.cost} ${card.cost}`}>{card.cost}</span>
            <span className="deck-card-list__name">{text.cards[card.id].name}</span>
            <span className="deck-card-list__count">×{count}</span>
            {onRemove && <button type="button" className="deck-card-list__remove"
              aria-label={text.freeBattle.removeCard.replace('{name}', text.cards[card.id].name)}
              onClick={() => { dismiss(); onRemove(card.id) }} />}
          </li>
        ))}
      </ul>
      {hovered && <CardHoverPreview card={hovered.card} anchor={hovered.anchor} owner={owner} text={text} onDismiss={dismiss} />}
    </>
  )
}
