import { cards } from '../../data/cards/index.ts'
import type { GameText } from '../../locales/types.ts'
import { CardDetails } from './CardDetails.tsx'
import { CardLibrary } from './CardLibrary.tsx'

export function CardCatalog({ text }: { text: GameText }) {
  return <CardLibrary cards={cards} text={text} renderDetails={card => <CardDetails key={card.id} card={card} text={text} />} />
}
