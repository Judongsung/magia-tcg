import { useState } from 'react'
import { cards } from '../../data/cards/index.ts'
import { loadIncludedWorkshopCards } from '../../data/workshop/includedCards.ts'
import type { GameText } from '../../locales/types.ts'
import { CardDetails } from './CardDetails.tsx'
import { CardLibrary } from './CardLibrary.tsx'

export function CardCatalog({ text: baseText }: { text: GameText }) {
  const [library] = useState(() => {
    const { customCards, text, loadFailed } = loadIncludedWorkshopCards(baseText)

    return {
      cards: [...cards, ...customCards],
      text,
      workshopCardIds: new Set(customCards.map(card => card.id)),
      workshopLoadFailed: loadFailed,
    }
  })

  return <CardLibrary {...library}
    renderDetails={card => <CardDetails key={card.id} card={card} text={library.text} />} />
}
