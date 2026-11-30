import { useCallback, useState } from 'react'
import { cardsById } from '../../data/cards/index.ts'
import type { CardHoverTarget } from '../shared/cardHoverTarget.ts'
import type { CardDefinition } from '../../game/cards/definition.ts'
import type { DeckCardEntry } from '../../game/decks/definition.ts'
import type { PlayerIndex } from '../../game/battle/types.ts'
import type { GameText } from '../../locales/types.ts'
import { cardOrder } from '../shared/cardOrder.ts'
import { CardHoverPreview } from '../shared/CardHoverPreview.tsx'
import { CardList } from '../shared/CardList.tsx'

export function DeckCardList({ entries, text, onRemove, owner, definitions = cardsById }: {
  entries: DeckCardEntry[]; text: GameText; onRemove?: (cardId: string) => void; owner?: PlayerIndex
  definitions?: ReadonlyMap<string, CardDefinition>
}) {
  const [hovered, setHovered] = useState<CardHoverTarget | null>(null)
  const dismiss = useCallback(() => setHovered(null), [])
  const compare = cardOrder(text.cards, document.documentElement.lang)
  const rows = entries.map(({ cardId, count }) => {
    const card = definitions.get(cardId)

    if (!card) throw new Error(`Unknown deck card: ${cardId}`)

    return { item: card, count, name: text.cards[card.id].name }
  }).sort((a, b) => compare(a.item, b.item))

  return (
    <>
      <CardList rows={rows} label={text.freeBattle.viewCards} text={text}
        onHover={(card, anchor) => setHovered({ card, anchor })} onLeave={dismiss}
        onRemove={onRemove && (cardId => { dismiss(); onRemove(cardId) })} />
      {hovered && <CardHoverPreview card={hovered.card} anchor={hovered.anchor} owner={owner} text={text} onDismiss={dismiss} />}
    </>
  )
}
