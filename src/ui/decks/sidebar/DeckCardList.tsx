import { useCallback, useState } from 'react'
import { cardsById } from '../../../game/cards/registry.ts'
import type { CardHoverTarget } from '../../shared/cards/hover/cardHoverTarget.ts'
import type { CardDefinition } from '../../../game/cards/definition.ts'
import type { DeckCardEntry } from '../../../game/decks/definition.ts'
import type { PlayerIndex } from '../../../game/battle/types.ts'
import type { GameText } from '../../../locales/types.ts'
import { cardOrder } from '../../shared/cards/list/cardOrder.ts'
import { CardHoverPreview } from '../../shared/cards/hover/CardHoverPreview.tsx'
import { CardList } from '../../shared/cards/list/CardList.tsx'

const CARD_ID_PLACEHOLDER = '{id}'

export function DeckCardList({ entries, text, onRemove, owner, definitions = cardsById }: {
  entries: DeckCardEntry[]; text: GameText; onRemove?: (cardId: string) => void; owner?: PlayerIndex
  definitions?: ReadonlyMap<string, CardDefinition>
}) {
  const [hovered, setHovered] = useState<CardHoverTarget | null>(null)
  const dismiss = useCallback(() => setHovered(null), [])
  const compare = cardOrder(text.cards, document.documentElement.lang)
  const rows = entries.map(({ cardId, count }) => {
    const copy = text.cards[cardId]
    const card = copy ? definitions.get(cardId) : undefined

    return {
      card,
      item: card ?? { id: cardId },
      count,
      name: card ? copy.name : text.freeBattle.unavailableCard.replace(CARD_ID_PLACEHOLDER, cardId),
    }
  }).sort((a, b) => a.card && b.card ? compare(a.card, b.card) : Number(!a.card) - Number(!b.card))

  return (
    <>
      <CardList rows={rows} label={text.freeBattle.viewCards} text={text}
        onHover={({ id }, anchor) => {
          const card = text.cards[id] ? definitions.get(id) : undefined

          if (card) setHovered({ card, anchor })
        }} onLeave={dismiss}
        onRemove={onRemove && (cardId => { dismiss(); onRemove(cardId) })} />
      {hovered && <CardHoverPreview findCard={id => definitions.get(id)} card={hovered.card} anchor={hovered.anchor} owner={owner} text={text} onDismiss={dismiss} />}
    </>
  )
}
